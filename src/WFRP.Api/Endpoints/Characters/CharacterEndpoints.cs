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
using WFRP.Rules.Derived;
using WFRP.Rules.Insanity;
using WFRP.Rules.Tests;

namespace WFRP.Api.Endpoints.Characters;

/// <summary>The wire shape for a saved character: the raw document plus the row's own bookkeeping columns.</summary>
public record CharacterResponseDto(Guid Id, int SchemaVersion, string Name, JsonNode? Document, DateTime CreatedUtc, DateTime UpdatedUtc);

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
                Document = body.GetRawText(),
                CreatedUtc = now,
                UpdatedUtc = now
            };

            appDb.Characters.Add(row);
            await appDb.SaveChangesAsync(ct);

            return TypedResults.Created($"/api/characters/{row.Id}", Project(row));
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapGet("/{id:guid}", async Task<Results<Ok<CharacterResponseDto>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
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

            return TryProject(row, out var dto, out var error)
                ? TypedResults.Ok(dto!)
                : TypedResults.BadRequest(error!);
        });

        group.MapGet("/", async Task<Results<Ok<List<CharacterResponseDto>>, BadRequest<ErrorEnvelope>, UnauthorizedHttpResult>>
            (HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var rows = await appDb.Characters.AsNoTracking()
                .Where(c => c.OwnerId == userId)
                .OrderBy(c => c.Name)
                .ToListAsync(ct);

            var projected = new List<CharacterResponseDto>();
            foreach (var row in rows)
            {
                if (!TryProject(row, out var dto, out var error))
                {
                    return TypedResults.BadRequest(error!);
                }

                projected.Add(dto!);
            }

            return TypedResults.Ok(projected);
        });

        group.MapPut("/{id:guid}", async Task<Results<Ok<CharacterResponseDto>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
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

            var error = await ValidateAsync(body, rulesDb, ct);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            existing.SchemaVersion = body.GetProperty("schemaVersion").GetInt32();
            existing.Name = body.GetProperty("name").GetString() ?? "";
            existing.Document = body.GetRawText();
            existing.UpdatedUtc = DateTime.UtcNow;

            try
            {
                await appDb.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException)
            {
                // Deleted by a concurrent request between the ownership fetch above and this save --
                // the row is gone, so the existence-hiding 404 is the right answer, not a 500.
                return TypedResults.NotFound();
            }

            return TypedResults.Ok(Project(existing));
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapDelete("/{id:guid}", async Task<Results<NoContent, NotFound, UnauthorizedHttpResult>>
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

            try
            {
                await appDb.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException)
            {
                // Already gone by the time the delete landed -- still a 404, not a 500.
                return TypedResults.NotFound();
            }

            return TypedResults.NoContent();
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

            var document = JsonNode.Parse(existing.Document)!;
            if (existing.SchemaVersion < CharacterSchemaValidator.CurrentVersion)
            {
                document = CharacterMigrations.Migrate(document, existing.SchemaVersion, CharacterSchemaValidator.CurrentVersion);
            }

            var obj = document.AsObject();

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

            try
            {
                await appDb.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException)
            {
                return TypedResults.NotFound();
            }

            return TypedResults.Ok(Project(existing));
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        // Story 22: Chapter IX's Fear/Terror/breaking-point tests and cure eligibility. The FIRST
        // offer-only shape in this codebase (AD-13: the app computes and offers, the GM applies the
        // consequence via the PUT above) -- read-only GETs, no antiforgery filter, nothing ever
        // written to `appDb`. The caller supplies the roll (already made, physically or by a future
        // `/api/roll`, story 26) and this just resolves it against the named character's stored
        // Will Power -- WFRP.Rules does the calculating (AD-13), this file only reads the document
        // and shapes the response.
        group.MapGet("/{id:guid}/insanity/fear-test",
            async Task<Results<Ok<InsanityTestOffer>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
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

            var willPower = ReadCharacteristic(MigratedDocument(existing), "WP");
            var result = FearTerror.FearTest(willPower, modifier, roll);
            if (!result.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(result.Refusal!));
            }

            return TypedResults.Ok(ToOffer(result.Value));
        });

        group.MapGet("/{id:guid}/insanity/terror-test",
            async Task<Results<Ok<TerrorTestOffer>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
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

            var document = MigratedDocument(existing);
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
            async Task<Results<Ok<BreakingPointOfferDto>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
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

            var document = MigratedDocument(existing);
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
            async Task<Results<Ok<CureEligibilityDto>, NotFound, UnauthorizedHttpResult>>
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

            var document = MigratedDocument(existing);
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
    }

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
    /// The story 22 offer endpoints' read path: migrates a stale-version row up to
    /// <see cref="CharacterSchemaValidator.CurrentVersion"/> in memory, same as <see cref="Project"/>
    /// below, but returned as the mutable <see cref="JsonObject"/> shape those endpoints need to
    /// index into (<c>state.insanity</c>, <c>insanities[].insanitySlug</c>, ...) rather than the
    /// wire DTO. Never persisted -- these endpoints never call <c>SaveChangesAsync</c>.
    /// </summary>
    private static JsonObject MigratedDocument(CharacterDocument row)
    {
        var document = JsonNode.Parse(row.Document)!;
        if (row.SchemaVersion < CharacterSchemaValidator.CurrentVersion)
        {
            document = CharacterMigrations.Migrate(document, row.SchemaVersion, CharacterSchemaValidator.CurrentVersion);
        }

        return document.AsObject();
    }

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

    /// <summary>
    /// Migrates a stale-version row up to <see cref="CharacterSchemaValidator.CurrentVersion"/> in
    /// memory before returning it -- §2.3's "migrates on read via a pure v(n) → v(n+1) function;
    /// the document is rewritten on next save. No in-place database migration of jsonb." The row
    /// itself is untouched; only a subsequent PUT of this same (now v2) document persists it.
    /// </summary>
    private static CharacterResponseDto Project(CharacterDocument row)
    {
        var document = JsonNode.Parse(row.Document);
        var schemaVersion = row.SchemaVersion;

        if (document is not null && schemaVersion < CharacterSchemaValidator.CurrentVersion)
        {
            document = CharacterMigrations.Migrate(document, schemaVersion, CharacterSchemaValidator.CurrentVersion);
            schemaVersion = CharacterSchemaValidator.CurrentVersion;
        }

        return new(row.Id, schemaVersion, row.Name, document, row.CreatedUtc, row.UpdatedUtc);
    }

    /// <summary>
    /// <see cref="Project"/>, guarded: an unregistered migration version or a corrupted
    /// non-object document (<c>CharacterMigrations.Migrate</c>/<c>JsonNode.AsObject()</c>'s
    /// <see cref="InvalidOperationException"/>) is data corruption at read time, not a request this
    /// caller can fix by retrying -- still an AD-3 <see cref="ErrorEnvelope"/>, never an unhandled
    /// 500, consistent with every other write path in this file.
    /// </summary>
    private static bool TryProject(CharacterDocument row, out CharacterResponseDto? result, out ErrorEnvelope? error)
    {
        try
        {
            result = Project(row);
            error = null;
            return true;
        }
        catch (InvalidOperationException ex)
        {
            result = null;
            error = new ErrorEnvelope("character_migration_failed", $"Couldn't read this character: {ex.Message}", null);
            return false;
        }
    }

    private static bool TryGetUserId(HttpContext ctx, out Guid userId) =>
        Guid.TryParse(ctx.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out userId);
}
