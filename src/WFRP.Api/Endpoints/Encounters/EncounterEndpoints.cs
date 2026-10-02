using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Characters;
using WFRP.Api.Combat;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Encounters;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Endpoints.Roll;
using WFRP.Api.Endpoints.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Combat;
using WFRP.Rules.Insanity;

namespace WFRP.Api.Endpoints.Encounters;

public sealed record EncounterRefRequest(string? Type, string? Id, string? Slug);

public sealed record CreateEncounterRequest(string? Name);

public sealed record AddCombatantRequest(EncounterRefRequest? Ref, string? Label, int? Count);

public sealed record DamageRequest(string? CombatantId, int? Amount, string? Location, bool IgnoreArmour = false, bool Unarmed = false);

public sealed record EncounterSummaryDto(Guid Id, string Name, int Round, int CombatantCount, DateTime UpdatedUtc);

public sealed record CharacterStateDto(int Fortune, int Fate, int Insanity);

/// <summary>
/// One combatant resolved at the read boundary (AD-12): the enriched stat block through the existing
/// projections, or a typed unresolved reference. <c>WoundState</c> is derived from the encounter's own
/// wounds, so it is present either way. <c>RollRef</c> is the ready roll-endpoint reference.
/// </summary>
public sealed record CombatantResolutionDto(
    string Status, string? Kind, string? Name, RollRef? RollRef,
    CharacterStatBlockDto? Character, StatBlockDetailDto? StatBlock, string? DisabledBookCode,
    CharacterStateDto? CharacterState, string WoundState, string? MissingId);

public sealed record EncounterResponseDto(
    Guid Id, int SchemaVersion, string Name, JsonNode? Document,
    IReadOnlyDictionary<string, CombatantResolutionDto> Resolutions, DateTime CreatedUtc, DateTime UpdatedUtc);

public sealed record DamageResultDto(
    string CombatantId, int Raw, int ToughnessBonus, int ArmourPoints, string? Location, bool IgnoreArmour,
    int Reduced, int WoundsBefore, int WoundsAfter, bool CriticalOffered, int? CriticalValue, string? CriticalLocation,
    int InsanityPointOffered, bool? BreakingPointOffered, string Working, EncounterResponseDto Encounter);

/// <summary>
/// CAP-13 (story 27): owner-scoped encounter documents. Every document write runs
/// schema -> reference validation (AD-11) -> invariants -> persist. Two server-only operations own the
/// derived numbers: add-combatant (<c>wounds.max</c>) and apply-damage (TB + AP, the floor, the critical
/// trigger -- all from <c>WFRP.Rules</c>, AD-13). Everything else is a whole-document PUT.
/// </summary>
public static partial class EncounterEndpoints
{
    private const int MaxCount = 20;

    [GeneratedRegex(@"^c(\d+)$")]
    private static partial Regex SlotId();

    public static void MapEncounterEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/encounters").RequireAuthorization();

        group.MapPost("/", CreateAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapGet("/", ListAsync);
        group.MapGet("/{id:guid}", GetAsync);
        group.MapPut("/{id:guid}", PutAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapDelete("/{id:guid}", DeleteAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapPost("/{id:guid}/combatants", AddCombatantAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapPost("/{id:guid}/damage", DamageAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
    }

    // ---- CRUD ---------------------------------------------------------------------------------

    private static async Task<Results<Created<EncounterResponseDto>, BadRequest<ErrorEnvelope>, UnauthorizedHttpResult>>
        CreateAsync(CreateEncounterRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
            IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var document = new JsonObject
        {
            ["schemaVersion"] = EncounterSchemaValidator.CurrentVersion,
            ["name"] = request.Name,
            ["combatants"] = new JsonArray(),
            ["round"] = 1,
            ["activeIndex"] = 0,
            ["log"] = new JsonArray(),
        };

        if (Check(document) is { } error)
        {
            return TypedResults.BadRequest(error);
        }

        var now = DateTime.UtcNow;
        var row = new EncounterDocument
        {
            Id = Guid.NewGuid(), OwnerId = userId, SchemaVersion = EncounterSchemaValidator.CurrentVersion,
            Name = request.Name!, Document = document.ToJsonString(), CreatedUtc = now, UpdatedUtc = now,
        };
        appDb.Encounters.Add(row);
        await appDb.SaveChangesAsync(ct);

        return TypedResults.Created($"/api/encounters/{row.Id}", await ProjectAsync(row, document, userId, appDb, rulesDb, books, logs, ct));
    }

    private static async Task<Results<Ok<List<EncounterSummaryDto>>, BadRequest<ErrorEnvelope>, UnauthorizedHttpResult>>
        ListAsync(HttpContext ctx, AppDbContext appDb, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var rows = await appDb.Encounters.AsNoTracking().Where(e => e.OwnerId == userId)
            .OrderByDescending(e => e.UpdatedUtc).ToListAsync(ct);

        var summaries = new List<EncounterSummaryDto>();
        foreach (var row in rows)
        {
            if (!TryRead(row, out var document, out var error))
            {
                return TypedResults.BadRequest(error!);
            }

            summaries.Add(new EncounterSummaryDto(
                row.Id, row.Name, document!["round"]?.GetValue<int>() ?? 1,
                (document["combatants"] as JsonArray)?.Count ?? 0, row.UpdatedUtc));
        }

        return TypedResults.Ok(summaries);
    }

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        GetAsync(Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books,
            ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var row = await appDb.Encounters.AsNoTracking().FirstOrDefaultAsync(e => e.Id == id && e.OwnerId == userId, ct);
        if (row is null)
        {
            return TypedResults.NotFound(NotFoundError);
        }

        if (!TryRead(row, out var document, out var error))
        {
            return TypedResults.BadRequest(error!);
        }

        return TypedResults.Ok(await ProjectAsync(row, document!, userId, appDb, rulesDb, books, logs, ct));
    }

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        PutAsync(Guid id, JsonElement body, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
            IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var row = await appDb.Encounters.FirstOrDefaultAsync(e => e.Id == id && e.OwnerId == userId, ct);
        if (row is null)
        {
            return TypedResults.NotFound(NotFoundError);
        }

        var schemaError = EncounterSchemaValidator.Validate(body);
        if (schemaError is not null)
        {
            return TypedResults.BadRequest(schemaError);
        }

        // Only refs the stored document does not already hold are re-checked: a slot whose referent was
        // deleted since must still be editable (a dangling reference is a state, not an error).
        using var stored = JsonDocument.Parse(row.Document);
        var held = HeldRefs(stored.RootElement);
        var refError = await EncounterReferenceValidator.ValidateAsync(appDb, rulesDb, userId, body, held, ct);
        if (refError is not null)
        {
            return TypedResults.BadRequest(refError);
        }

        var invariantError = EncounterInvariants.Validate(body).FirstOrDefault();
        if (invariantError is not null)
        {
            return TypedResults.BadRequest(invariantError);
        }

        row.SchemaVersion = body.GetProperty("schemaVersion").GetInt32();
        row.Name = body.GetProperty("name").GetString() ?? "";
        row.Document = body.GetRawText();
        row.UpdatedUtc = DateTime.UtcNow;

        // ponytail: last write wins -- ceiling is one writer per encounter; upgrade is an If-Match on UpdatedUtc.
        if (!await TrySaveAsync(appDb, ct))
        {
            return TypedResults.NotFound(NotFoundError);
        }

        return TypedResults.Ok(await ProjectAsync(row, JsonNode.Parse(row.Document)!.AsObject(), userId, appDb, rulesDb, books, logs, ct));
    }

    private static async Task<Results<NoContent, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        DeleteAsync(Guid id, HttpContext ctx, AppDbContext appDb, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var row = await appDb.Encounters.FirstOrDefaultAsync(e => e.Id == id && e.OwnerId == userId, ct);
        if (row is null)
        {
            return TypedResults.NotFound(NotFoundError);
        }

        appDb.Encounters.Remove(row);
        return await TrySaveAsync(appDb, ct) ? TypedResults.NoContent() : TypedResults.NotFound(NotFoundError);
    }

    // ---- POST /{id}/combatants ------------------------------------------------------------------

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        AddCombatantAsync(Guid id, AddCombatantRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
            IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var row = await appDb.Encounters.FirstOrDefaultAsync(e => e.Id == id && e.OwnerId == userId, ct);
        if (row is null)
        {
            return TypedResults.NotFound(NotFoundError);
        }

        if (!TryRead(row, out var document, out var readError))
        {
            return TypedResults.BadRequest(readError!);
        }

        var count = request.Count ?? 1;
        if (count is < 1 or > MaxCount)
        {
            return TypedResults.BadRequest(new ErrorEnvelope("invalid_count", $"count is 1-{MaxCount}; got {count}.", "count"));
        }

        var rollRef = ToRollRef(request.Ref);
        if (rollRef is null)
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "invalid_reference", "ref is { type: \"character\", id } or { type: \"statblock\", slug }.", "ref"));
        }

        var (profile, resolveError) = await CombatantResolver.ResolveAsync(
            rollRef, "ref", userId, appDb, rulesDb, books, logs.CreateLogger(nameof(EncounterEndpoints)), ct);
        if (profile is null)
        {
            return TypedResults.BadRequest(resolveError!.Code == "reference_unresolved"
                ? new ErrorEnvelope("unresolved_reference", resolveError.Message, "ref")
                : resolveError);
        }

        if (profile.Characteristics.W is not { } max)
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "absent-characteristic", $"{profile.Ref.Name} has no Wounds characteristic, so there is no maximum to track.", "ref"));
        }

        var combatants = document!["combatants"]!.AsArray();
        var used = combatants.OfType<JsonObject>()
            .Select(c => SlotId().Match(c["id"]?.GetValue<string>() ?? ""))
            .Where(m => m.Success).Select(m => int.Parse(m.Groups[1].Value)).ToHashSet();
        var baseLabel = string.IsNullOrWhiteSpace(request.Label) ? profile.Ref.Name : request.Label.Trim();

        for (var n = 0; n < count; n++)
        {
            var slot = 1;
            while (used.Contains(slot))
            {
                slot++;
            }

            used.Add(slot);
            combatants.Add(new JsonObject
            {
                ["id"] = $"c{slot}",
                ["label"] = count > 1 ? $"{baseLabel} {(char)('A' + n)}" : baseLabel,
                ["ref"] = ToStoredRef(request.Ref!),
                ["wounds"] = new JsonObject { ["current"] = profile.State?.Wounds ?? max, ["max"] = max },
                ["conditions"] = new JsonArray(),
                ["criticalValue"] = 0,
                ["notes"] = "",
            });
        }

        if (Check(document) is { } error)
        {
            return TypedResults.BadRequest(error);
        }

        row.SchemaVersion = EncounterSchemaValidator.CurrentVersion;
        row.Document = document.ToJsonString();
        row.UpdatedUtc = DateTime.UtcNow;
        if (!await TrySaveAsync(appDb, ct))
        {
            return TypedResults.NotFound(NotFoundError);
        }

        return TypedResults.Ok(await ProjectAsync(row, document, userId, appDb, rulesDb, books, logs, ct));
    }

    // ---- POST /{id}/damage ----------------------------------------------------------------------

    private static async Task<Results<Ok<DamageResultDto>, BadRequest<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        DamageAsync(Guid id, DamageRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
            IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var row = await appDb.Encounters.FirstOrDefaultAsync(e => e.Id == id && e.OwnerId == userId, ct);
        if (row is null)
        {
            return TypedResults.NotFound(NotFoundError);
        }

        if (!TryRead(row, out var document, out var readError))
        {
            return TypedResults.BadRequest(readError!);
        }

        if (request.Amount is null or < 0)
        {
            return TypedResults.BadRequest(new ErrorEnvelope("invalid_amount", "amount is raw damage, a whole number of 0 or more.", "amount"));
        }

        var amount = request.Amount.Value;

        if (!request.IgnoreArmour && string.IsNullOrWhiteSpace(request.Location))
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "location_required", "Name the hit location the attack roll returned, or set ignoreArmour.", "location"));
        }

        var slot = document!["combatants"]!.AsArray().OfType<JsonObject>().FirstOrDefault(c => c["id"]?.GetValue<string>() == request.CombatantId);
        if (slot is null)
        {
            return TypedResults.NotFound(new ErrorEnvelope(
                "combatant_not_found", $"This encounter has no combatant '{request.CombatantId}'.", "combatantId"));
        }

        var (profile, _) = await CombatantResolver.ResolveAsync(
            RollRefOf(slot["ref"]!.AsObject()), "ref", userId, appDb, rulesDb, books, logs.CreateLogger(nameof(EncounterEndpoints)), ct);
        if (profile is null)
        {
            var missing = MissingIdOf(slot["ref"]!.AsObject());
            return TypedResults.NotFound(new ErrorEnvelope(
                "reference_unresolved",
                $"'{missing}' no longer resolves, so its Toughness Bonus and armour are unknown. Edit its wounds directly instead.",
                "combatantId"));
        }

        if (profile.Characteristics.TB is not { } toughnessBonus)
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "absent-characteristic", $"{profile.Ref.Name} has no Toughness Bonus.", "combatantId"));
        }

        var location = request.IgnoreArmour ? null : request.Location!.Trim();
        var armour = location is null ? 0 : AttackDamage.EffectiveArmourPoints(HitLocation.ArmourAt(location, profile.Armour), request.Unarmed);
        var wounds = slot["wounds"]!.AsObject();
        var result = DamageApplication.Apply(amount, toughnessBonus, armour, wounds["current"]!.GetValue<int>());

        wounds["current"] = result.WoundsAfter;
        if (result.CriticalOffered)
        {
            slot["criticalValue"] = result.CriticalValue;
        }

        var label = slot["label"]!.GetValue<string>();
        var working =
            $"{label} takes {amount} damage{(location is null ? ", armour ignored" : $" at {location}")}: " +
            $"{result.Reduced} after TB {toughnessBonus} + AP {armour}; wounds {result.WoundsBefore} to {result.WoundsAfter}" +
            (result.CriticalOffered ? $"; critical offered, Critical Value {result.CriticalValue}" : "");
        document["log"]!.AsArray().Add(new JsonObject
        {
            ["ts"] = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
            ["text"] = working,
            ["source"] = "rolled",
        });

        if (Check(document) is { } error)
        {
            return TypedResults.BadRequest(error);
        }

        row.Document = document.ToJsonString();
        row.UpdatedUtc = DateTime.UtcNow;
        if (!await TrySaveAsync(appDb, ct))
        {
            return TypedResults.NotFound(NotFoundError);
        }

        var gain = CriticalHits.InsanityPointsGained(result.CriticalOffered);
        return TypedResults.Ok(new DamageResultDto(
            request.CombatantId!, amount, toughnessBonus, armour, location, request.IgnoreArmour,
            result.Reduced, result.WoundsBefore, result.WoundsAfter, result.CriticalOffered, result.CriticalValue,
            location is null ? null : CriticalHits.CriticalLocation(location),
            gain,
            result.CriticalOffered && profile.InsanityPoints is { } ip ? InsanityPoints.IsBreakingPointOffered(ip, gain) : null,
            working,
            await ProjectAsync(row, document, userId, appDb, rulesDb, books, logs, ct)));
    }

    // ---- read boundary: a resolution per combatant --------------------------------------------

    private static async Task<EncounterResponseDto> ProjectAsync(
        EncounterDocument row, JsonObject document, Guid userId, AppDbContext appDb, RulesDbContext rulesDb,
        IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        var log = logs.CreateLogger(nameof(EncounterEndpoints));
        var resolutions = new Dictionary<string, CombatantResolutionDto>();
        var details = new Dictionary<string, StatBlockDetailDto?>();

        foreach (var slot in document["combatants"]!.AsArray().OfType<JsonObject>())
        {
            var wounds = slot["wounds"]!.AsObject();
            var woundState = WoundState.Classify(wounds["current"]!.GetValue<int>(), wounds["max"]!.GetValue<int>()).ToString();
            var reference = slot["ref"]!.AsObject();
            var rollRef = RollRefOf(reference);

            var (profile, _) = await CombatantResolver.ResolveAsync(rollRef, "ref", userId, appDb, rulesDb, books, log, ct);
            if (profile is null)
            {
                resolutions[slot["id"]!.GetValue<string>()] = new CombatantResolutionDto(
                    "unresolved", null, null, null, null, null, null, null, woundState, MissingIdOf(reference));
                continue;
            }

            StatBlockDetailDto? detail = null;
            if (rollRef.Kind == "statBlock")
            {
                if (!details.TryGetValue(rollRef.Slug!, out detail))
                {
                    detail = details[rollRef.Slug!] = await StatBlockDetails.LoadIgnoringFilterAsync(rulesDb, rollRef.Slug!, ct);
                }
            }

            resolutions[slot["id"]!.GetValue<string>()] = new CombatantResolutionDto(
                "resolved", profile.Ref.Kind, profile.Ref.Name, rollRef, profile.Sheet, detail,
                detail is not null && !books.IsUnrestricted && !books.BookCodes.Contains(detail.Book) ? detail.Book : null,
                profile.State is { } s ? new CharacterStateDto(s.Fortune, s.Fate, s.Insanity) : null,
                woundState, null);
        }

        return new EncounterResponseDto(row.Id, row.SchemaVersion, row.Name, document, resolutions, row.CreatedUtc, row.UpdatedUtc);
    }

    // ---- helpers --------------------------------------------------------------------------------

    private static readonly ErrorEnvelope NotFoundError = new("encounter_not_found", "No such encounter.", null);

    /// <summary>The server-built write pipeline for documents it assembles itself (schema, then invariants).</summary>
    private static ErrorEnvelope? Check(JsonObject document)
    {
        using var parsed = JsonDocument.Parse(document.ToJsonString());
        return EncounterSchemaValidator.Validate(parsed.RootElement)
            ?? EncounterInvariants.Validate(parsed.RootElement).FirstOrDefault();
    }

    /// <summary>
    /// Read path: migrate a stale row up to the current version in memory and re-validate it against the
    /// current schema. A migration that throws or yields an invalid document is
    /// <c>encounter_migration_failed</c>, never a 500 and never a silent drop.
    /// </summary>
    private static bool TryRead(EncounterDocument row, out JsonObject? document, out ErrorEnvelope? error)
    {
        try
        {
            var node = JsonNode.Parse(row.Document)!;
            if (row.SchemaVersion < EncounterSchemaValidator.CurrentVersion)
            {
                node = EncounterMigrations.Migrate(node, row.SchemaVersion, EncounterSchemaValidator.CurrentVersion);
                using var parsed = JsonDocument.Parse(node.ToJsonString());
                if (EncounterSchemaValidator.Validate(parsed.RootElement) is { } invalid)
                {
                    throw new InvalidOperationException(invalid.Message);
                }
            }

            document = node.AsObject();
            error = null;
            return true;
        }
        catch (Exception ex) when (ex is InvalidOperationException or JsonException)
        {
            document = null;
            error = new ErrorEnvelope(
                "encounter_migration_failed",
                $"Couldn't read this encounter (schemaVersion {row.SchemaVersion}): {ex.Message}", null);
            return false;
        }
    }

    private static HashSet<string> HeldRefs(JsonElement root)
    {
        var held = new HashSet<string>();
        if (root.TryGetProperty("combatants", out var combatants) && combatants.ValueKind == JsonValueKind.Array)
        {
            foreach (var c in combatants.EnumerateArray())
            {
                if (c.TryGetProperty("ref", out var r) && EncounterReferenceValidator.Key(r) is { } key)
                {
                    held.Add(key);
                }
            }
        }

        return held;
    }

    private static async Task<bool> TrySaveAsync(AppDbContext appDb, CancellationToken ct)
    {
        try
        {
            await appDb.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            // Deleted by a concurrent request between the ownership fetch and this save.
            return false;
        }
    }

    /// <summary>Stored <c>{ type, id|slug }</c> -> roll wire <c>{ kind, id|slug }</c>. A non-GUID character id
    /// maps to an empty Guid, which resolves to nothing (unresolved), never an exception.</summary>
    private static RollRef RollRefOf(JsonObject reference) =>
        reference["type"]!.GetValue<string>() == "character"
            ? new RollRef("character", Guid.TryParse(reference["id"]!.GetValue<string>(), out var id) ? id : Guid.Empty, null)
            : new RollRef("statBlock", null, reference["slug"]!.GetValue<string>());

    private static string MissingIdOf(JsonObject reference) =>
        reference["type"]!.GetValue<string>() == "character" ? reference["id"]!.GetValue<string>() : reference["slug"]!.GetValue<string>();

    private static RollRef? ToRollRef(EncounterRefRequest? reference) => reference switch
    {
        { Type: "character", Id: { } id } when Guid.TryParse(id, out var guid) => new RollRef("character", guid, null),
        { Type: "statblock", Slug: { } slug } => new RollRef("statBlock", null, slug),
        _ => null,
    };

    private static JsonObject ToStoredRef(EncounterRefRequest reference) =>
        reference.Type == "character"
            ? new JsonObject { ["type"] = "character", ["id"] = Guid.Parse(reference.Id!).ToString() }
            : new JsonObject { ["type"] = "statblock", ["slug"] = reference.Slug };
}
