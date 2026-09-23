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

namespace WFRP.Api.Endpoints.Characters;

/// <summary>The wire shape for a saved character: the raw document plus the row's own bookkeeping columns.</summary>
public record CharacterResponseDto(Guid Id, int SchemaVersion, string Name, JsonNode? Document, DateTime CreatedUtc, DateTime UpdatedUtc);

/// <summary>NDM Chapter VII's customisation method (story 18): the sire's bloodline slug, the one
/// input the overlay can't derive on its own -- unlike the randomised method it never rolls
/// `NDM:7-1`, so the caller names the bloodline (`character.v2`'s `vampire.type` requires one
/// regardless, and the flat-modifier table's Necrarch/Strigoi exception needs it too).</summary>
public sealed record VampireOverlayRequest(string? Bloodline);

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
