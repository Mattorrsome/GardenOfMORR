using System.Diagnostics.CodeAnalysis;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Npcs;
using WFRP.Rules;
using WFRP.Rules.Advancement;
using WFRP.Rules.Derived;
using WFRP.Rules.Insanity;
using WFRP.Rules.Tests;

namespace WFRP.Api.Endpoints.Characters;

/// <summary>The wire shape for a saved character: the raw document plus the row's own bookkeeping columns.
/// <c>Version</c> is the row's concurrency token (Postgres <c>xmin</c>, story 29b): send it back as
/// <c>If-Match: "&lt;version&gt;"</c> on PUT/DELETE to refuse a write over someone else's change.</summary>
public record CharacterResponseDto(Guid Id, int SchemaVersion, string Name, JsonNode? Document, DateTime CreatedUtc, DateTime UpdatedUtc, uint Version);

/// <summary>One row of the saved-library list (<c>GET /api/characters?kind=</c>). <c>Race</c> is the race slug
/// (the client labels it); <c>Unreadable</c> is null, <c>newer_version</c> or <c>migration_failed</c>, and for
/// an unreadable row Race and CareerName are null.</summary>
public record CharacterSummaryDto(Guid Id, string Name, string Kind, string? Race, string? CareerName, DateTime UpdatedUtc, uint Version, string? Unreadable);

/// <summary>NDM Chapter VII's customisation method (story 18): the sire's bloodline slug, the one
/// input the overlay can't derive on its own -- unlike the randomised method it never rolls
/// `NDM:7-1`, so the caller names the bloodline (`character.v2`'s `vampire.type` requires one
/// regardless, and the flat-modifier table's Necrarch/Strigoi exception needs it too).</summary>
public sealed record VampireOverlayRequest(string? Bloodline);

/// <summary>A resolved skill/characteristic test, wire shape for <see cref="TestResult"/>.</summary>
public sealed record InsanityTestOffer(int Roll, int Target, bool Success, int Degrees);

/// <summary>A resolved Terror test offer, including what a failure would cost and whether that
/// gain lands the character at the breaking point (story 22's nested-offer rule).</summary>
public sealed record TerrorTestOffer(
    InsanityTestOffer Test, bool Terrified, int InsanityPointsGained, bool BreakingPointOffered, bool RetryAllowed);

/// <summary>One breaking-point path eligible for the offer (story 22's per-disorder overrides).</summary>
public sealed record BreakingPointPathDto(string Path, string? DisorderSlug);

/// <summary>
/// The breaking-point offer: every eligible path, whether Heart of Despair overrides the ordinary
/// outcome with a suicide fixation, and -- only when the caller supplied a roll -- the resolved
/// Will Power Test for the chosen path plus what its failure costs.
/// </summary>
public sealed record BreakingPointOfferDto(
    IReadOnlyList<BreakingPointPathDto> EligiblePaths,
    bool SuicideFixationOverride,
    InsanityTestOffer? Test,
    string? Path,
    string? DisorderSlugOnFailure,
    bool SuicideFixationOnFailure);

/// <summary>One cure method's static rule facts (Chapter IX) plus whether it is even meaningful
/// for this character right now (there is Insanity to cure). Neither method's die tables are
/// rolled here -- see `InsanityCures.cs`'s own doc comments for why.</summary>
public sealed record CureMethodDto(bool Available, string Description);

/// <summary>Cure eligibility for every path this story models. Shallya is never available -- its
/// two spell slugs are not yet identified in the magic seed (spec's own acknowledged gap).</summary>
public sealed record CureEligibilityDto(int CurrentInsanityPoints, CureMethodDto Surgery, CureMethodDto Drugs, CureMethodDto Shallya);

/// <summary>
/// The wire shape for exactly one <see cref="AdvancePurchase"/> (story 23, CAP-9 wiring over the
/// unchanged story-15 engine). <c>Kind</c> selects which of the seven cases applies; every other
/// field is null unless that case needs it. Trust-boundary facts the engine needs
/// (<c>AlreadyKnown</c>, <c>CurrentMastery</c>, <c>TrappingsHeld</c>, <c>AlreadyUsed</c>) are
/// computed server-side from the caller's own saved document, never taken from the request -- a
/// client claiming "already known: false" must not be able to buy the same skill twice.
/// </summary>
public sealed record AdvancePurchaseRequest(
    string Kind,
    string? Key,
    string? SkillSlug,
    string? TalentSlug,
    string? TargetCareerSlug,
    string? SpecialTrainingKind);

/// <summary>The <c>/advance</c> success response: the freshly-persisted character plus the three
/// "permitted and flagged, never gated" markers <see cref="AdvanceOutcome"/> carries. Never written
/// to the document itself -- there is no field for them; `rules-engine.md` treats them as UI/GM
/// signals only.</summary>
public sealed record AdvanceResponseDto(
    CharacterResponseDto Character, int XpCost, bool RequiresGmApproval, bool IsSpecialTraining, bool TrappingsIncomplete);

/// <summary>
/// Owner-scoped CRUD over <see cref="CharacterDocument"/> (data-model.md §2.1, §2.5). Every write
/// runs the same three-stage pipeline: <see cref="CharacterInvariants"/> first (pure, gives the
/// human rule-text refusal AD-3 wants for the write-time invariants the schema either can't express
/// or expresses only as a generic `additionalProperties` violation), then
/// <see cref="CharacterSchemaValidator"/> (the authoritative shape contract), then
/// <see cref="CharacterReferenceValidator"/> (AD-11, needs a database round-trip so it runs last).
/// A non-owner request for an existing id returns 404, never 403 — <c>AuthEndpoints.cs</c>'s
/// existence-hiding precedent. Handlers return <c>TypedResults</c> behind an explicit
/// <c>Results&lt;...&gt;</c> union, per AGENTS.md's Minimal API guidance and `CareersEndpoints.cs`'s
/// precedent, so the generated OpenAPI document is honest about every response shape.
/// </summary>
public static class CharacterEndpoints
{
    public static void MapCharacterEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/characters").RequireAuthorization();

        group.MapPost("/", async Task<Results<Created<CharacterResponseDto>, BadRequest<ErrorEnvelope>, UnauthorizedHttpResult>>
            (JsonElement body, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var error = await ValidateAsync(body, rulesDb, ct);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            var now = DateTime.UtcNow;
            var row = new CharacterDocument
            {
                Id = Guid.NewGuid(),
                OwnerId = userId,
                SchemaVersion = body.GetProperty("schemaVersion").GetInt32(),
                Name = body.GetProperty("name").GetString() ?? "",
                Kind = KindOf(body),
                Document = body.GetRawText(),
                CreatedUtc = now,
                UpdatedUtc = now
            };

            appDb.Characters.Add(row);
            await appDb.SaveChangesAsync(ct);

            return TypedResults.Created($"/api/characters/{row.Id}", ToDto(row, JsonNode.Parse(row.Document)));
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapGet("/{id:guid}", async Task<Results<Ok<CharacterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var row = await appDb.Characters.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);

            if (row is null)
            {
                return TypedResults.NotFound();
            }

            return TryReadDocument(row, out var document, out var error)
                ? TypedResults.Ok(ToDto(row, document))
                : error!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(error) : TypedResults.BadRequest(error);
        });

        group.MapGet("/", async Task<Results<Ok<List<CharacterResponseDto>>, Ok<List<CharacterSummaryDto>>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, UnauthorizedHttpResult>>
            (string? kind, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            if (kind is not null)
            {
                if (kind is not ("pc" or "npc"))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope("unknown_kind", $"'{kind}' is not pc or npc.", "kind"));
                }

                return TypedResults.Ok(await ListSummariesAsync(appDb, rulesDb, userId, kind, ct));
            }

            var rows = await appDb.Characters.AsNoTracking()
                .Where(c => c.OwnerId == userId)
                .OrderBy(c => c.Name)
                .ToListAsync(ct);

            var projected = new List<CharacterResponseDto>();
            foreach (var row in rows)
            {
                if (!TryReadDocument(row, out var document, out var error))
                {
                    return error!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(error) : TypedResults.BadRequest(error);
                }

                projected.Add(ToDto(row, document));
            }

            return TypedResults.Ok(projected);
        });

        group.MapPut("/{id:guid}", async Task<Results<Ok<CharacterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, JsonElement body, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            // A row written by a newer deploy (still there after a rollback) is never overwritten by
            // this older shape -- that would silently drop the fields this app doesn't know about.
            if (existing.SchemaVersion > CharacterSchemaValidator.CurrentVersion)
            {
                return TypedResults.Conflict(
                    DocumentGuards.NewerVersion("character", existing.SchemaVersion, CharacterSchemaValidator.CurrentVersion));
            }

            var error = await ValidateAsync(body, rulesDb, ct);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            existing.SchemaVersion = body.GetProperty("schemaVersion").GetInt32();
            existing.Name = body.GetProperty("name").GetString() ?? "";
            existing.Kind = KindOf(body);
            existing.Document = body.GetRawText();
            existing.UpdatedUtc = DateTime.UtcNow;

            return await DocumentGuards.SaveAsync(appDb, existing, DocumentGuards.IfMatch(ctx), ct) switch
            {
                SaveOutcome.Saved => TypedResults.Ok(ToDto(existing, JsonNode.Parse(existing.Document))),
                SaveOutcome.Gone => TypedResults.NotFound(),
                _ => TypedResults.Conflict(DocumentGuards.EditConflict),
            };
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapDelete("/{id:guid}", async Task<Results<NoContent, NotFound, Conflict<ErrorEnvelope>, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            appDb.Characters.Remove(existing);

            return await DocumentGuards.SaveAsync(appDb, existing, DocumentGuards.IfMatch(ctx), ct) switch
            {
                SaveOutcome.Saved => TypedResults.NoContent(),
                SaveOutcome.Gone => TypedResults.NotFound(),
                _ => TypedResults.Conflict(DocumentGuards.EditConflict),
            };
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        // Story 23 (CAP-9 wiring): applies exactly one AdvancePurchase directly -- unlike story 22's
        // offer-then-separate-apply insanity endpoints, a legal purchase here is charged and written
        // immediately. Projects the saved document + RulesDbContext rows into WFRP.Rules.Advancement's
        // plain AdvancementState/AdvancePurchase pair, calls AdvancementEngine.Advance UNCHANGED, and
        // on success writes straight through the same three-stage pipeline every other write uses.
        group.MapPost("/{id:guid}/advance",
            async Task<Results<Ok<AdvanceResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, AdvancePurchaseRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            if (!TryReadDocument(existing, out var document, out var readError))
            {
                return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
            }

            var careerHistory = document["careerHistory"]!.AsArray();
            var currentEntry = careerHistory.Count > 0 ? careerHistory[^1]!.AsObject() : null;
            var currentCareerSlug = currentEntry?["careerSlug"]?.GetValue<string>();
            if (currentCareerSlug is null)
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "no_current_career", "This character has no current career to advance from.", "careerHistory"));
            }

            var currentSummary = await BuildCareerSummaryAsync(rulesDb, currentCareerSlug, ct);
            if (currentSummary is null)
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "unresolved_reference", $"'{currentCareerSlug}' does not resolve to a career row.", "careerHistory.careerSlug"));
            }

            var purchaseResolution = await BuildPurchaseAsync(rulesDb, document, request, ct);
            if (purchaseResolution.Error is not null)
            {
                return TypedResults.BadRequest(purchaseResolution.Error);
            }

            var state = new AdvancementState(
                ReadAdvances(document), currentSummary, new XpState(GetInt(document, "xp", "total"), GetInt(document, "xp", "spent")));

            var outcome = AdvancementEngine.Advance(state, purchaseResolution.Purchase!);
            if (!outcome.IsSuccess)
            {
                return TypedResults.BadRequest(new ErrorEnvelope(outcome.Refusal!.Code, outcome.Refusal.Message, outcome.Refusal.Field));
            }

            ApplyOutcome(document, purchaseResolution.Purchase!, outcome.Value, currentCareerSlug, currentEntry!);

            var updated = document.Deserialize<JsonElement>();
            var error = await ValidateAsync(updated, rulesDb, ct);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            existing.SchemaVersion = CharacterSchemaValidator.CurrentVersion;
            existing.Document = updated.GetRawText();
            existing.UpdatedUtc = DateTime.UtcNow;

            // No If-Match here: the token alone turns two racing read-modify-writes into one 409.
            return await DocumentGuards.SaveAsync(appDb, existing, null, ct) switch
            {
                SaveOutcome.Saved => TypedResults.Ok(new AdvanceResponseDto(
                    ToDto(existing, JsonNode.Parse(existing.Document)), outcome.Value.XpCost, outcome.Value.RequiresGmApproval,
                    outcome.Value.IsSpecialTraining, outcome.Value.TrappingsIncomplete)),
                SaveOutcome.Gone => TypedResults.NotFound(),
                _ => TypedResults.Conflict(DocumentGuards.EditConflict),
            };
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        // NDM Chapter VII's customisation method (story 18): generate a living NPC normally, then
        // overlay the Vampire template onto it. Mirrors the PUT handler's ownership fetch and
        // three-stage `ValidateAsync` pipeline; the only new precondition is the single "already
        // vampire" 409, which also covers "not living" (the schema has no separate alive/dead
        // state -- same refusal, same reason).
        group.MapPost("/{id:guid}/vampire-overlay",
            async Task<Results<Ok<CharacterResponseDto>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult, Conflict<ErrorEnvelope>>>
            (Guid id, VampireOverlayRequest body, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            // A non-nullable `string Bloodline` would let ASP.NET Core's model binding reject a
            // missing field with the framework's own error shape, before this handler even runs --
            // breaking the "one error envelope" consistency every other write path in this file
            // maintains. Validated explicitly here instead.
            if (string.IsNullOrEmpty(body.Bloodline))
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "missing_bloodline", "A bloodline is required.", "bloodline"));
            }

            var bloodline = body.Bloodline;
            if (!NpcGenerationContent.VampireBloodlineSlugs.Contains(bloodline))
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "unknown_bloodline", $"'{bloodline}' is not a vampire bloodline.", "bloodline"));
            }

            if (!TryReadDocument(existing, out var obj, out var readError))
            {
                return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
            }

            // Single refusal covers BOTH "already a vampire" and "not living" -- the schema has
            // no separate alive/dead state to check.
            if (obj["vampire"] is not null)
            {
                return TypedResults.Conflict(new ErrorEnvelope(
                    "already_vampire", "This character is already a vampire, or is not a living NPC.", "vampire"));
            }

            ApplyVampireOverlay(obj, bloodline);

            var updated = obj.Deserialize<JsonElement>();
            var error = await ValidateAsync(updated, rulesDb, ct);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            existing.SchemaVersion = CharacterSchemaValidator.CurrentVersion;
            existing.Document = updated.GetRawText();
            existing.UpdatedUtc = DateTime.UtcNow;

            // Two racing overlays both pass the not-vampire check above; the token makes one of them 409.
            return await DocumentGuards.SaveAsync(appDb, existing, null, ct) switch
            {
                SaveOutcome.Saved => TypedResults.Ok(ToDto(existing, JsonNode.Parse(existing.Document))),
                SaveOutcome.Gone => TypedResults.NotFound(),
                _ => TypedResults.Conflict(DocumentGuards.EditConflict),
            };
        }).AddEndpointFilter<AntiforgeryEndpointFilter>().RequireRateLimiting("generation");

        // Story 22: Chapter IX's Fear/Terror/breaking-point tests and cure eligibility. The FIRST
        // offer-only shape in this codebase (AD-13: the app computes and offers, the GM applies the
        // consequence via the PUT above) -- read-only GETs, no antiforgery filter, nothing ever
        // written to `appDb`. The caller supplies the roll (already made, physically or by a future
        // `/api/roll`, story 26) and this just resolves it against the named character's stored
        // Will Power -- WFRP.Rules does the calculating (AD-13), this file only reads the document
        // and shapes the response.
        group.MapGet("/{id:guid}/insanity/fear-test",
            async Task<Results<Ok<InsanityTestOffer>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, int roll, HttpContext ctx, AppDbContext appDb, CancellationToken ct, int modifier = 0) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            if (!TryReadDocument(existing, out var document, out var readError))
            {
                return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
            }

            var willPower = ReadCharacteristic(document, "WP");
            var result = FearTerror.FearTest(willPower, modifier, roll);
            if (!result.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(result.Refusal!));
            }

            return TypedResults.Ok(ToOffer(result.Value));
        });

        group.MapGet("/{id:guid}/insanity/terror-test",
            async Task<Results<Ok<TerrorTestOffer>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, int roll, HttpContext ctx, AppDbContext appDb, CancellationToken ct, int modifier = 0) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            if (!TryReadDocument(existing, out var document, out var readError))
            {
                return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
            }
            var willPower = ReadCharacteristic(document, "WP");
            var result = FearTerror.TerrorTest(willPower, modifier, roll);
            if (!result.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(result.Refusal!));
            }

            var outcome = result.Value;
            var currentInsanity = document["state"]?["insanity"]?.GetValue<int>() ?? 0;
            var breakingPointOffered = InsanityPoints.IsBreakingPointOffered(currentInsanity, outcome.InsanityPointsGained);

            return TypedResults.Ok(new TerrorTestOffer(
                ToOffer(outcome.Test), outcome.Terrified, outcome.InsanityPointsGained,
                breakingPointOffered, RetryAllowed: outcome.Terrified));
        });

        group.MapGet("/{id:guid}/insanity/breaking-point-test",
            async Task<Results<Ok<BreakingPointOfferDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, string? path, int? roll, HttpContext ctx, AppDbContext appDb, CancellationToken ct, int modifier = 0) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            if (!TryReadDocument(existing, out var document, out var readError))
            {
                return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
            }
            var heldSlugs = (document["insanities"] as JsonArray ?? [])
                .OfType<JsonObject>()
                .Select(o => o["insanitySlug"]?.GetValue<string>())
                .OfType<string>()
                .ToList();

            var eligible = InsanityPoints.EligibleBreakingPointPaths(heldSlugs);
            var suicideOverride = InsanityPoints.OverridesWithSuicideFixation(heldSlugs);
            var eligibleDtos = eligible.Select(o => new BreakingPointPathDto(o.Path.ToString(), o.DisorderSlug)).ToList();

            if (roll is null)
            {
                // No roll yet -- just the eligibility, so the GM can see which paths the fiction
                // could support before anyone rolls anything.
                return TypedResults.Ok(new BreakingPointOfferDto(eligibleDtos, suicideOverride, null, null, null, false));
            }

            if (!Enum.TryParse<BreakingPointPath>(path ?? nameof(BreakingPointPath.Ordinary), ignoreCase: true, out var chosenPath)
                || !eligible.Any(o => o.Path == chosenPath))
            {
                return TypedResults.BadRequest(new ErrorEnvelope("ineligible_breaking_point_path",
                    $"'{path}' is not an eligible breaking-point path for this character.", "path"));
            }

            var willPower = ReadCharacteristic(document, "WP");
            var resolution = InsanityPoints.ResolveBreakingPointTest(willPower, chosenPath, heldSlugs, modifier, roll.Value);
            if (!resolution.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(resolution.Refusal!));
            }

            return TypedResults.Ok(new BreakingPointOfferDto(
                eligibleDtos, suicideOverride, ToOffer(resolution.Value.Test), chosenPath.ToString(),
                resolution.Value.DisorderSlugOnFailure, resolution.Value.SuicideFixationOnFailure));
        });

        group.MapGet("/{id:guid}/insanity/cure-eligibility",
            async Task<Results<Ok<CureEligibilityDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            if (!TryReadDocument(existing, out var document, out var readError))
            {
                return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
            }
            var currentInsanity = document["state"]?["insanity"]?.GetValue<int>() ?? 0;
            var hasInsanityToCure = currentInsanity > 0;
            var canAttemptSurgery = hasInsanityToCure && HasTrainedSkill(document, "heal", spec: null);
            var canAttemptDrugs = hasInsanityToCure && HasTrainedSkill(document, "trade", "Apothecary");

            return TypedResults.Ok(new CureEligibilityDto(
                currentInsanity,
                new CureMethodDto(canAttemptSurgery,
                    "Heal (Int, Advanced) + Surgery talent, 1d10 hours; difficulty chosen from Table 9-2 " +
                    "(Challenging/Hard/Very Hard); a failed test botches per Table 9-3; the patient is " +
                    "reduced to 0 Wounds regardless of the test's outcome."),
                new CureMethodDto(canAttemptDrugs,
                    "Trade (Apothecary) at Very Hard (-30%); a failed test botches per Table 9-4 (Quack " +
                    "Medicine); suppresses Insanity Points for one week -- never cures."),
                new CureMethodDto(false,
                    "Two Shallyan prayers cure Insanity Points, but their spell slugs are not yet " +
                    "identified in the magic seed -- not offerable until that content is ingested.")));
        });

        group.MapCharacterExportEndpoints();
    }

    /// <summary>The kind-filtered library list: one slim row per saved character, never failing the whole
    /// list on one bad row -- an unreadable row is listed with <c>Unreadable</c> set instead. Rows saved
    /// before the Kind column existed (null) are matched by their document's own <c>kind</c>.</summary>
    private static async Task<List<CharacterSummaryDto>> ListSummariesAsync(
        AppDbContext appDb, RulesDbContext rulesDb, Guid userId, string kind, CancellationToken ct)
    {
        var rows = await appDb.Characters.AsNoTracking()
            .Where(c => c.OwnerId == userId && (c.Kind == kind || c.Kind == null))
            .OrderBy(c => c.Name)
            .ToListAsync(ct);

        // ponytail: null-Kind rows are checked in memory (a handful per owner, and only until each is next saved).
        var matching = rows.Where(r => (r.Kind ?? DocumentKind(r.Document)) == kind).ToList();

        var readable = new Dictionary<Guid, JsonObject>();
        var unreadable = new Dictionary<Guid, string>();
        foreach (var row in matching)
        {
            if (TryReadDocument(row, out var document, out var error))
            {
                readable[row.Id] = document;
            }
            else
            {
                unreadable[row.Id] = error!.Code == DocumentGuards.NewerVersionCode ? "newer_version" : "migration_failed";
            }
        }

        var lastSlugs = readable.ToDictionary(r => r.Key, r => LastCareerSlug(r.Value));
        var wanted = lastSlugs.Values.OfType<string>().Distinct().ToList();
        var names = await rulesDb.Careers.IgnoreQueryFilters().Where(c => wanted.Contains(c.Slug))
            .Select(c => new { c.Slug, c.Name }).ToDictionaryAsync(c => c.Slug, c => c.Name, ct);
        var creatureSlugs = wanted.Where(s => !names.ContainsKey(s)).ToList();
        if (creatureSlugs.Count > 0)
        {
            foreach (var c in await rulesDb.CreatureCareers.IgnoreQueryFilters().Where(c => creatureSlugs.Contains(c.Slug))
                         .Select(c => new { c.Slug, c.Name }).ToListAsync(ct))
            {
                names[c.Slug] = c.Name;
            }
        }

        return matching.Select(row => readable.TryGetValue(row.Id, out var document)
            ? new CharacterSummaryDto(
                row.Id, row.Name, kind, document["race"]?.GetValue<string>(),
                lastSlugs[row.Id] is { } slug && names.TryGetValue(slug, out var careerName) ? careerName : null,
                row.UpdatedUtc, row.Version, null)
            : new CharacterSummaryDto(row.Id, row.Name, kind, null, null, row.UpdatedUtc, row.Version, unreadable[row.Id])).ToList();
    }

    private static string? LastCareerSlug(JsonObject document) =>
        document["careerHistory"] is JsonArray { Count: > 0 } history ? history[^1]?["careerSlug"]?.GetValue<string>() : null;

    private static string? DocumentKind(string json)
    {
        try
        {
            return JsonNode.Parse(json)?["kind"]?.GetValue<string>();
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException)
        {
            return null;
        }
    }

    private static string? KindOf(JsonElement body) =>
        body.TryGetProperty("kind", out var kind) && kind.ValueKind == JsonValueKind.String ? kind.GetString() : null;

    /// <summary>
    /// NDM Chapter VII's customisation method (`Vampire Rules.md:99-121`): the flat modifiers
    /// applied as `advances` deltas (NEVER `baseCharacteristics`), the reset-to-zero Fate/Fortune,
    /// and the method's own (narrower than the randomised method's) trait/Blood Gift grant.
    /// Mutates <paramref name="document"/> in place.
    /// </summary>
    private static void ApplyVampireOverlay(JsonObject document, string bloodline)
    {
        var advances = document["advances"]!.AsObject();
        void AddAdvance(string key, int delta) =>
            advances[key] = (advances[key]?.GetValue<int>() ?? 0) + delta;

        AddAdvance("WS", 10);
        AddAdvance("S", 10);
        AddAdvance("T", 15);
        AddAdvance("Ag", 15);
        AddAdvance("WP", 10);
        if (bloodline is not ("necrarch" or "strigoi"))
        {
            AddAdvance("Fel", 10);
        }
        // ponytail: Necrarch/Strigoi sires "reduce the Character's Fellowship by half (round up)"
        // instead of +10% (Vampire Rules.md:113) -- a genuine DECREASE, which
        // `character.v2.schema.json`'s `advanceValue` (`minimum: 1`) cannot express, and
        // `baseCharacteristics` is frozen/never touched (this story's own rule). Skipped rather
        // than shipping a schema-illegal negative advance or silently mutating the Starting
        // Profile. Upgrade path: a future schema version needs a signed delta (or a dedicated
        // `vampire.fellowshipHalved` flag the reader applies) before this half of the rule has any
        // legal representation.
        AddAdvance("A", 1);
        AddAdvance("W", 6);
        AddAdvance("M", 2);
        AddAdvance("Mag", 1);

        // "Vampires do not gain Fate Points; any remaining Fate Points are lost" (Vampire
        // Rules.md:103) -- `advances` has no FP key at all (the schema forbids it), so this is
        // `state`, not an advance; fortune is clamped alongside it to keep
        // `state.fortune <= state.fate` intact.
        var state = document["state"]!.AsObject();
        state["fate"] = 0;
        state["fortune"] = 0;

        var bloodGifts = new List<string>
        {
            NpcGenerationContent.VampireBloodDrainGift,
            NpcGenerationContent.VampireNaturalNecromancerGift,
            NpcGenerationContent.VampiresCurseGift,
        };
        if (bloodline is "blood-dragon" or "lahmian" or "von-carstein")
        {
            bloodGifts.Add(NpcGenerationContent.VampirePassForHumanGift);
        }

        document["vampire"] = new JsonObject
        {
            ["type"] = bloodline,
            ["bloodGifts"] = new JsonArray([.. bloodGifts.Select(g => (JsonNode)JsonValue.Create(g))]),
        };

        var talents = document["talents"]!.AsArray();
        // Merge-by-slug, same convention `npcDraftAdapter.ts`/`toCharacterDocument` already use --
        // a living NPC that already holds one of these five slugs (e.g. `night-vision` from its
        // prior race/career build) must not end up with two entries for it.
        void AddTalent(string slug)
        {
            if (talents.Any(t => t!["talentSlug"]?.GetValue<string>() == slug))
            {
                return;
            }

            talents.Add(new JsonObject
            {
                ["talentSlug"] = slug,
                ["times"] = 1,
                ["source"] = "vampire-overlay",
            });
        }

        // Vampire Rules.md:115: the customisation method's own (narrower) trait grant --
        // Frightening is unconditional here, unlike the randomised method where Necrarch gets
        // Terrifying INSTEAD of Frightening; here Necrarch sires get BOTH, per the book's own
        // "add by sire" table (:119) adding Terrifying on top of the always-granted Frightening.
        AddTalent("keen-senses");
        AddTalent("frightening");
        AddTalent("natural-weapons");
        AddTalent("night-vision");
        AddTalent("undead");

        switch (bloodline)
        {
            case "necrarch":
                AddTalent("terrifying");
                break;
            case "strigoi":
                AddTalent("frenzy");
                break;
        }
    }

    // ---- Story 23: /advance's RulesDbContext projection + purchase-shape resolution ---------

    /// <summary>The caller-resolved <see cref="CareerSummary"/> projection of a <c>Career</c> row
    /// (AD-1) -- same shape <c>NpcGenerationEndpoints.cs:570</c> already builds for a `CareerEntry`
    /// purchase's target, reused for both the current career and (on a `CareerEntry` purchase) the
    /// target career.</summary>
    private static async Task<CareerSummary?> BuildCareerSummaryAsync(RulesDbContext db, string careerSlug, CancellationToken ct)
    {
        var career = await db.Careers
            .Include(c => c.Advances)
            .Include(c => c.Exits).ThenInclude(e => e.ToCareer)
            .Include(c => c.SkillOptions).ThenInclude(o => o.Skill)
            .Include(c => c.TalentOptions).ThenInclude(o => o.Talent)
            .FirstOrDefaultAsync(c => c.Slug == careerSlug, ct);

        if (career is null)
        {
            return null;
        }

        var ceilings = new Dictionary<AdvanceKey, int>();
        foreach (var a in career.Advances)
        {
            if (Enum.TryParse<AdvanceKey>(a.Stat, out var key))
            {
                ceilings[key] = a.Value;
            }
        }

        var exitSlugs = career.Exits.Select(e => e.ToCareer.Slug).ToHashSet();
        var offeredSkills = career.SkillOptions.Select(o => o.Skill.Slug).ToHashSet();
        var offeredTalents = career.TalentOptions.Where(o => o.Talent is not null).Select(o => o.Talent!.Slug).ToHashSet();
        var tier = career.Type == "Advanced" ? CareerTier.Advanced : CareerTier.Basic;

        return new CareerSummary(career.Slug, tier, exitSlugs, new CareerScheme(ceilings), offeredSkills, offeredTalents);
    }

    /// <summary>Plain possession check (AD-13 draws the line at "is this legal", not "does the
    /// character already own X"): does the caller's `equipment.trappings` already list at least one
    /// alternative from every `CareerTrappingOption` choice group the target career defines. A
    /// group with no resolvable (non-null) trapping row is skipped -- nothing to check it against,
    /// so it never blocks an otherwise-legal entry.</summary>
    private static async Task<bool> ComputeTrappingsHeldAsync(RulesDbContext db, string careerSlug, JsonObject document, CancellationToken ct)
    {
        var groups = await db.CareerTrappingOptions
            .Where(o => o.Career.Slug == careerSlug && o.TrappingId != null)
            .Select(o => new { o.GroupIndex, Slug = o.Trapping!.Slug })
            .ToListAsync(ct);

        if (groups.Count == 0)
        {
            return true;
        }

        var held = new HashSet<string>(
            (document["equipment"]?["trappings"] as JsonArray ?? [])
                .OfType<JsonObject>()
                .Select(t => t["trappingSlug"]?.GetValue<string>())
                .OfType<string>());

        return groups.GroupBy(g => g.GroupIndex).All(group => group.Any(g => held.Contains(g.Slug)));
    }

    private static Dictionary<AdvanceKey, int> ReadAdvances(JsonObject document)
    {
        var result = new Dictionary<AdvanceKey, int>();
        if (document["advances"] is JsonObject advances)
        {
            foreach (var prop in advances)
            {
                if (Enum.TryParse<AdvanceKey>(prop.Key, out var key) && prop.Value is JsonValue v && v.TryGetValue<int>(out var amount))
                {
                    result[key] = amount;
                }
            }
        }

        return result;
    }

    private static int GetInt(JsonObject document, string objectName, string property) =>
        document[objectName] is JsonObject obj && obj[property] is JsonValue v && v.TryGetValue<int>(out var value) ? value : 0;

    private sealed record PurchaseResolution(AdvancePurchase? Purchase, ErrorEnvelope? Error);

    /// <summary>Maps the wire <see cref="AdvancePurchaseRequest"/> onto one of the engine's seven
    /// <see cref="AdvancePurchase"/> cases, resolving every trust-boundary fact (already-known,
    /// current mastery, trappings held, already-used) from the caller's own saved document rather
    /// than trusting the request for it.</summary>
    private static async Task<PurchaseResolution> BuildPurchaseAsync(
        RulesDbContext rulesDb, JsonObject document, AdvancePurchaseRequest request, CancellationToken ct)
    {
        switch (request.Kind)
        {
            case "characteristic":
                return TryParseAdvanceKey(request.Key, out var characteristicKey)
                    ? new PurchaseResolution(new AdvancePurchase.CharacteristicAdvance(characteristicKey), null)
                    : new PurchaseResolution(null, InvalidKey(request.Key));

            case "skill":
                return string.IsNullOrEmpty(request.SkillSlug)
                    ? new PurchaseResolution(null, MissingField("skillSlug"))
                    : new PurchaseResolution(new AdvancePurchase.SkillPurchase(request.SkillSlug, HasSkill(document, request.SkillSlug)), null);

            case "skillMastery":
            {
                if (string.IsNullOrEmpty(request.SkillSlug))
                {
                    return new PurchaseResolution(null, MissingField("skillSlug"));
                }

                var currentMastery = FindSkillMastery(document, request.SkillSlug);
                return currentMastery is null
                    ? new PurchaseResolution(null, new ErrorEnvelope(
                        "skill-not-known", $"'{request.SkillSlug}' is not a skill this character already knows.", "skillSlug"))
                    : new PurchaseResolution(new AdvancePurchase.SkillMastery(request.SkillSlug, currentMastery.Value), null);
            }

            case "talent":
                return string.IsNullOrEmpty(request.TalentSlug)
                    ? new PurchaseResolution(null, MissingField("talentSlug"))
                    : new PurchaseResolution(new AdvancePurchase.TalentPurchase(request.TalentSlug), null);

            case "careerEntry":
            {
                if (string.IsNullOrEmpty(request.TargetCareerSlug))
                {
                    return new PurchaseResolution(null, MissingField("targetCareerSlug"));
                }

                var target = await BuildCareerSummaryAsync(rulesDb, request.TargetCareerSlug, ct);
                if (target is null)
                {
                    return new PurchaseResolution(null, new ErrorEnvelope(
                        "unresolved_reference", $"'{request.TargetCareerSlug}' does not resolve to a career row.", "targetCareerSlug"));
                }

                var trappingsHeld = await ComputeTrappingsHeldAsync(rulesDb, request.TargetCareerSlug, document, ct);
                return new PurchaseResolution(new AdvancePurchase.CareerEntry(target, trappingsHeld), null);
            }

            case "specialTraining":
                if (request.SpecialTrainingKind == "skill" && !string.IsNullOrEmpty(request.SkillSlug))
                {
                    return new PurchaseResolution(new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Skill, request.SkillSlug), null);
                }

                if (request.SpecialTrainingKind == "talent" && !string.IsNullOrEmpty(request.TalentSlug))
                {
                    return new PurchaseResolution(new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Talent, request.TalentSlug), null);
                }

                return new PurchaseResolution(null, new ErrorEnvelope(
                    "invalid_special_training", "specialTrainingKind must be 'skill' or 'talent', with the matching slug field set.",
                    "specialTrainingKind"));

            case "freeAdvance":
                return TryParseAdvanceKey(request.Key, out var freeAdvanceKey)
                    ? new PurchaseResolution(new AdvancePurchase.FreeAdvance(freeAdvanceKey, document["freeAdvance"] is not null), null)
                    : new PurchaseResolution(null, InvalidKey(request.Key));

            default:
                return new PurchaseResolution(null, new ErrorEnvelope(
                    "invalid_purchase_kind", $"'{request.Kind}' is not a recognised advance purchase kind.", "kind"));
        }
    }

    private static bool TryParseAdvanceKey(string? value, out AdvanceKey key)
    {
        key = default;
        return value is not null && Enum.TryParse(value, out key);
    }

    private static ErrorEnvelope InvalidKey(string? value) => new(
        "invalid_advance_key", $"'{value}' is not an advanceable characteristic.", "key");

    private static ErrorEnvelope MissingField(string field) => new(
        $"missing_{field}", $"{field} is required for this purchase kind.", field);

    private static bool HasSkill(JsonObject document, string skillSlug) =>
        document["skills"]!.AsArray().OfType<JsonObject>().Any(s => s["skillSlug"]?.GetValue<string>() == skillSlug);

    private static int? FindSkillMastery(JsonObject document, string skillSlug) =>
        document["skills"]!.AsArray().OfType<JsonObject>()
            .FirstOrDefault(s => s["skillSlug"]?.GetValue<string>() == skillSlug)
            ?["mastery"]?.GetValue<int>();

    /// <summary>
    /// Applies a successful <see cref="AdvanceOutcome"/> to the in-memory document (AD-13: the
    /// engine judges, this only writes down what it already decided). `careerHistory[].advancesTaken`
    /// is updated live on every characteristic-affecting purchase -- never replayed or recomputed at
    /// career-change time -- so "closing" the current entry on a `CareerEntry` purchase is simply
    /// appending the new one; the just-superseded entry's `advancesTaken` is already correct.
    /// `completed` is never engine-set (Design Notes: player/GM-owned, informational only).
    /// </summary>
    private static void ApplyOutcome(
        JsonObject document, AdvancePurchase purchase, AdvanceOutcome outcome, string currentCareerSlug, JsonObject currentCareerEntry)
    {
        var xp = document["xp"]!.AsObject();
        xp["spent"] = (xp["spent"]?.GetValue<int>() ?? 0) + outcome.XpCost;

        var provenance = $"career:{currentCareerSlug}";

        switch (purchase)
        {
            case AdvancePurchase.CharacteristicAdvance c:
                SetAdvance(document, currentCareerEntry, c.Key, outcome.UpdatedAdvanceTotal!.Value);
                break;

            case AdvancePurchase.FreeAdvance f:
                SetAdvance(document, currentCareerEntry, f.Key, outcome.UpdatedAdvanceTotal!.Value);
                document["freeAdvance"] = f.Key.ToString();
                break;

            case AdvancePurchase.SkillPurchase s:
                AddSkillIfAbsent(document, s.SkillSlug, provenance);
                break;

            case AdvancePurchase.SkillMastery m:
                SetSkillMastery(document, m.SkillSlug, outcome.UpdatedMastery!.Value, provenance);
                break;

            case AdvancePurchase.TalentPurchase t:
                AddOrIncrementTalent(document, t.TalentSlug, provenance);
                break;

            case AdvancePurchase.SpecialTraining { Kind: SpecialTrainingKind.Skill } st:
                AddSkillIfAbsent(document, st.TargetSlug, provenance);
                break;

            case AdvancePurchase.SpecialTraining st:
                AddOrIncrementTalent(document, st.TargetSlug, provenance);
                break;

            case AdvancePurchase.CareerEntry ce:
                document["careerHistory"]!.AsArray().Add(new JsonObject
                {
                    ["careerSlug"] = ce.Target.Slug,
                    ["completed"] = false,
                    ["advancesTaken"] = new JsonObject(),
                });
                break;
        }
    }

    private static void SetAdvance(JsonObject document, JsonObject currentCareerEntry, AdvanceKey key, int updatedTotal)
    {
        document["advances"]!.AsObject()[key.ToString()] = updatedTotal;

        var taken = currentCareerEntry["advancesTaken"]!.AsObject();
        taken[key.ToString()] = (taken[key.ToString()]?.GetValue<int>() ?? 0) + AdvanceKeys.StepFor(key);
    }

    private static void AddSkillIfAbsent(JsonObject document, string skillSlug, string source)
    {
        var skills = document["skills"]!.AsArray();
        if (skills.OfType<JsonObject>().Any(s => s["skillSlug"]?.GetValue<string>() == skillSlug))
        {
            return; // already known -- a second row would be a duplicate the schema's uniqueItems refuses
        }

        skills.Add(new JsonObject { ["skillSlug"] = skillSlug, ["spec"] = null, ["mastery"] = 0, ["source"] = source });
    }

    private static void SetSkillMastery(JsonObject document, string skillSlug, int mastery, string source)
    {
        var entry = document["skills"]!.AsArray().OfType<JsonObject>()
            .FirstOrDefault(s => s["skillSlug"]?.GetValue<string>() == skillSlug);
        if (entry is null)
        {
            return;
        }

        entry["mastery"] = mastery;
        entry["source"] = source;
    }

    private static void AddOrIncrementTalent(JsonObject document, string talentSlug, string source)
    {
        var talents = document["talents"]!.AsArray();
        var entry = talents.OfType<JsonObject>().FirstOrDefault(t => t["talentSlug"]?.GetValue<string>() == talentSlug);
        if (entry is not null)
        {
            entry["times"] = (entry["times"]?.GetValue<int>() ?? 0) + 1;
            entry["source"] = source;
            return;
        }

        talents.Add(new JsonObject { ["talentSlug"] = talentSlug, ["times"] = 1, ["source"] = source });
    }

    private static async Task<ErrorEnvelope?> ValidateAsync(JsonElement body, RulesDbContext rulesDb, CancellationToken ct)
    {
        var invariantError = CharacterInvariants.Validate(body).FirstOrDefault();
        if (invariantError is not null)
        {
            return invariantError;
        }

        var schemaError = CharacterSchemaValidator.Validate(body);
        if (schemaError is not null)
        {
            return schemaError;
        }

        return await CharacterReferenceValidator.ValidateAsync(rulesDb, body, ct);
    }

    /// <summary>
    /// The one character read seam (story 29b): every reader -- the CRUD reads, advance,
    /// vampire-overlay, the story 22 offer endpoints, export and <c>CombatantResolver</c> -- goes
    /// through here. A row from a newer deploy is refused (<c>document_from_newer_version</c>); a stale
    /// row is migrated up to <see cref="CharacterSchemaValidator.CurrentVersion"/> in memory and
    /// re-validated against the current schema (§2.3: rewritten only on the next save). A throwing
    /// step, a corrupt document or an invalid migration result is <c>character_migration_failed</c>.
    /// </summary>
    internal static bool TryReadDocument(CharacterDocument row, [NotNullWhen(true)] out JsonObject? document, out ErrorEnvelope? error) =>
        DocumentGuards.TryRead(
            "character", row.SchemaVersion, row.Document, CharacterSchemaValidator.CurrentVersion,
            CharacterMigrations.Migrate, CharacterSchemaValidator.Validate, "character_migration_failed", out document, out error);

    /// <summary>The wire DTO for a document already at the current version (written, or read through <see cref="TryReadDocument"/>).</summary>
    private static CharacterResponseDto ToDto(CharacterDocument row, JsonNode? document) =>
        new(row.Id, CharacterSchemaValidator.CurrentVersion, row.Name, document, row.CreatedUtc, row.UpdatedUtc, row.Version);

    /// <summary>Current value of a Main Profile characteristic (`baseCharacteristics.{key}` +
    /// `advances.{key}`) -- null propagates both a character who does not possess it (AD-14) and a
    /// document too malformed to even have the container object straight into
    /// <c>SkillTest.Test</c>'s own absent-characteristic refusal, rather than an unhandled NRE/500
    /// (AD-3: a refusal is a returned value, never an unhandled exception).</summary>
    private static int? ReadCharacteristic(JsonObject document, string key)
    {
        if (document["baseCharacteristics"] is not JsonObject baseCharacteristics)
        {
            return null;
        }

        var baseValue = baseCharacteristics[key];
        if (baseValue is null || baseValue.GetValueKind() == JsonValueKind.Null)
        {
            return null;
        }

        var advance = (document["advances"] as JsonObject)?[key]?.GetValue<int>() ?? 0;
        return Characteristics.CurrentCharacteristic(baseValue.GetValue<int>(), advance);
    }

    /// <summary>Whether the document carries a trained link to the named skill -- optionally with
    /// a specialisation, matched the way a grouped skill's spec is always matched elsewhere in this
    /// document (case-insensitive; `Trade (Apothecary)` is `skillSlug: "trade"`, `spec: "Apothecary"`).
    /// Every skill link in a saved character is a link the owner holds, so presence alone is
    /// "trained" -- there is no separate untrained/trained flag on the wire shape to check.</summary>
    private static bool HasTrainedSkill(JsonObject document, string skillSlug, string? spec) =>
        document["skills"] is JsonArray skills && skills.OfType<JsonObject>().Any(s =>
            string.Equals(s["skillSlug"]?.GetValue<string>(), skillSlug, StringComparison.Ordinal)
            && (spec is null || string.Equals(s["spec"]?.GetValue<string>(), spec, StringComparison.OrdinalIgnoreCase)));

    private static InsanityTestOffer ToOffer(TestResult test) => new(test.Roll, test.Target, test.Success, test.Degrees);

    private static ErrorEnvelope ToError(RuleRefusal refusal) => new(refusal.Code, refusal.Message, refusal.Field);

    internal static bool TryGetUserId(HttpContext ctx, out Guid userId) =>
        Guid.TryParse(ctx.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out userId);
}
