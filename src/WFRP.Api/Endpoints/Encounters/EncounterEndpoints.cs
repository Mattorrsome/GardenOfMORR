using System.Diagnostics.CodeAnalysis;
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
using WFRP.Rules.Dice;
using WFRP.Rules.Insanity;

namespace WFRP.Api.Endpoints.Encounters;

public sealed record EncounterRefRequest(string? Type, string? Id, string? Slug);

public sealed record CreateEncounterRequest(string? Name);

public sealed record AddCombatantRequest(EncounterRefRequest? Ref, string? Label, int? Count, int? Initiative = null);

public sealed record AddCombatantsRequest(IReadOnlyList<AddCombatantRequest>? Items);

public sealed record DamageRequest(string? CombatantId, int? Amount, string? Location, bool IgnoreArmour = false, bool Unarmed = false);

public sealed record EncounterSummaryDto(Guid Id, string Name, int Round, int CombatantCount, DateTime UpdatedUtc, uint Version);

public sealed record CharacterStateDto(int Fortune, int Fate, int Insanity);

/// <summary>
/// One combatant resolved at the read boundary (AD-12): the enriched stat block through the existing
/// projections, a typed unresolved reference, or <c>manual</c> (a GM-typed entry with nothing to resolve;
/// every referent field null). <c>WoundState</c> is derived from the encounter's own
/// wounds, so it is present either way. <c>RollRef</c> is the ready roll-endpoint reference.
/// </summary>
public sealed record CombatantResolutionDto(
    string Status, string? Kind, string? Name, RollRef? RollRef,
    CharacterStatBlockDto? Character, StatBlockDetailDto? StatBlock, string? DisabledBookCode,
    CharacterStateDto? CharacterState, string WoundState, string? MissingId,
    IReadOnlyList<string>? HitLocations = null,
    string? HitLocationTableCode = null, IReadOnlyList<HitLocationRowDto>? HitLocationTable = null,
    int? UnarmedDamage = null, bool HasNaturalWeapon = false, int? ToughnessBonus = null);

/// <summary>One row of a combatant's hit-location table; <c>ArmourPoints</c> is the server-derived AP there (AD-13).</summary>
public sealed record HitLocationRowDto(int RollMin, int RollMax, string Location, int ArmourPoints, int Soak);

public sealed record EncounterResponseDto(
    Guid Id, int SchemaVersion, string Name, JsonNode? Document,
    IReadOnlyDictionary<string, CombatantResolutionDto> Resolutions, DateTime CreatedUtc, DateTime UpdatedUtc, uint Version);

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
        group.MapPost("/{id:guid}/combatants/batch", AddCombatantsAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapPost("/{id:guid}/damage", DamageAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapEncounterInitiativeEndpoints();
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
            ["nameCounters"] = new JsonObject(),
            ["mode"] = "edit",
            ["phase"] = "setup",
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

    private static async Task<Results<Ok<List<EncounterSummaryDto>>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, UnauthorizedHttpResult>>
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
                return error!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(error) : TypedResults.BadRequest(error);
            }

            summaries.Add(new EncounterSummaryDto(
                row.Id, row.Name, document!["round"]?.GetValue<int>() ?? 1,
                (document["combatants"] as JsonArray)?.Count ?? 0, row.UpdatedUtc, row.Version));
        }

        return TypedResults.Ok(summaries);
    }

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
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
            return error!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(error) : TypedResults.BadRequest(error);
        }

        return TypedResults.Ok(await ProjectAsync(row, document!, userId, appDb, rulesDb, books, logs, ct));
    }

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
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

        if (!TryRead(row, out var current, out var readError))
        {
            return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
        }

        var ifMatch = DocumentGuards.IfMatch(ctx);
        if (!DocumentGuards.MatchesVersion(ifMatch, row.Version))
        {
            return TypedResults.Conflict(DocumentGuards.EditConflict);
        }

        var schemaError = EncounterSchemaValidator.Validate(body);
        if (schemaError is not null)
        {
            return TypedResults.BadRequest(schemaError);
        }

        // Only refs the stored document does not already hold are re-checked: a slot whose referent was
        // deleted since must still be editable (a dangling reference is a state, not an error).
        using var stored = JsonSerializer.SerializeToDocument(current);
        var held = HeldRefs(stored.RootElement);
        var refError = await EncounterReferenceValidator.ValidateAsync(appDb, rulesDb, userId, body, held, ct);
        if (refError is not null)
        {
            return TypedResults.BadRequest(refError);
        }

        var invariantError = EncounterInvariants.Validate(body).FirstOrDefault()
            ?? EncounterInvariants.ValidateEdit(stored.RootElement, body);
        if (invariantError is not null)
        {
            return TypedResults.BadRequest(invariantError);
        }

        row.SchemaVersion = body.GetProperty("schemaVersion").GetInt32();
        row.Name = body.GetProperty("name").GetString() ?? "";
        row.Document = body.GetRawText();
        row.UpdatedUtc = DateTime.UtcNow;

        return await DocumentGuards.SaveAsync(appDb, row, ifMatch, ct) switch
        {
            SaveOutcome.Saved => TypedResults.Ok(await ProjectAsync(row, JsonNode.Parse(row.Document)!.AsObject(), userId, appDb, rulesDb, books, logs, ct)),
            SaveOutcome.Gone => TypedResults.NotFound(NotFoundError),
            _ => TypedResults.Conflict(DocumentGuards.EditConflict),
        };
    }

    private static async Task<Results<NoContent, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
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
        return await DocumentGuards.SaveAsync(appDb, row, DocumentGuards.IfMatch(ctx), ct) switch
        {
            SaveOutcome.Saved => TypedResults.NoContent(),
            SaveOutcome.Gone => TypedResults.NotFound(NotFoundError),
            _ => TypedResults.Conflict(DocumentGuards.EditConflict),
        };
    }

    // ---- POST /{id}/combatants ------------------------------------------------------------------

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        AddCombatantAsync(Guid id, AddCombatantRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
            IBookFilter books, IDieSource dice, ILoggerFactory logs, CancellationToken ct)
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
            return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
        }

        var combatants = document!["combatants"]!.AsArray();
        var used = combatants.OfType<JsonObject>()
            .Select(c => SlotId().Match(c["id"]?.GetValue<string>() ?? ""))
            .Where(m => m.Success).Select(m => int.Parse(m.Groups[1].Value)).ToHashSet();

        int NextSlot()
        {
            var slot = 1;
            while (!used.Add(slot))
            {
                slot++;
            }

            return slot;
        }

        if (request.Ref?.Type == "manual")
        {
            // A GM-typed entry: nothing to resolve, count ignored, inserted at its initiative.
            if (string.IsNullOrWhiteSpace(request.Label))
            {
                return TypedResults.BadRequest(new ErrorEnvelope("manual_label_required", "A manual entry needs a label.", "label"));
            }

            if (request.Initiative is < 0 or > EncounterInitiativeEndpoints.MaxInitiative)
            {
                return EncounterInitiativeEndpoints.InvalidInitiative(request.Initiative, "initiative");
            }

            // No initiative: the entry goes last, like any unset slot, and never blocks Run or Start.
            var at = combatants.Count;
            if (request.Initiative is { } given)
            {
                var ordered = combatants.OfType<JsonObject>().TakeWhile(c => c["initiative"] is not null)
                    .Select(c => new InitiativeEntry(c["initiative"]!.GetValue<int>(), null)).ToList();
                at = Initiative.InsertionIndex(ordered, new InitiativeEntry(given, null), dice);
                var active = document["activeIndex"]!.GetValue<int>();
                if (combatants.Count > 0 && at <= active)
                {
                    document["activeIndex"] = active + 1; // the active turn stays on the same combatant
                }
            }

            combatants.Insert(at, new JsonObject
            {
                ["id"] = $"c{NextSlot()}",
                ["label"] = request.Label.Trim(),
                ["baseName"] = null,
                ["ref"] = new JsonObject { ["type"] = "manual" },
                ["wounds"] = new JsonObject { ["current"] = 0, ["max"] = 0 },
                ["conditions"] = new JsonArray(),
                ["criticalValue"] = 0,
                ["notes"] = "",
                ["initiative"] = request.Initiative,
            });

            return await SaveAddedAsync(row, document, userId, appDb, rulesDb, books, logs, ct);
        }

        var refused = await AppendResolvedAsync(
            document, NextSlot, request, "", userId, appDb, rulesDb, books, logs.CreateLogger(nameof(EncounterEndpoints)), ct);
        if (refused is not null)
        {
            return Refusal(refused);
        }

        return await SaveAddedAsync(row, document, userId, appDb, rulesDb, books, logs, ct);
    }

    private static Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>
        Refusal(ErrorEnvelope error) =>
        error.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(error) : TypedResults.BadRequest(error);

    // ---- POST /{id}/combatants/batch ------------------------------------------------------------

    // ponytail: sanity limit on one request, not a rule of the game; raise if a real table needs more.
    private const int MaxBatchItems = 50;

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        AddCombatantsAsync(Guid id, AddCombatantsRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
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
            return Refusal(readError!);
        }

        if (request.Items is not { Count: >= 1 and <= MaxBatchItems } items)
        {
            return TypedResults.BadRequest(new ErrorEnvelope("invalid_batch", $"items holds 1-{MaxBatchItems} combatants to add.", "items"));
        }

        var combatants = document!["combatants"]!.AsArray();
        var used = combatants.OfType<JsonObject>()
            .Select(c => SlotId().Match(c["id"]?.GetValue<string>() ?? ""))
            .Where(m => m.Success).Select(m => int.Parse(m.Groups[1].Value)).ToHashSet();

        int NextSlot()
        {
            var slot = 1;
            while (!used.Add(slot))
            {
                slot++;
            }

            return slot;
        }

        var log = logs.CreateLogger(nameof(EncounterEndpoints));
        for (var i = 0; i < items.Count; i++)
        {
            var prefix = $"items[{i}].";
            var item = items[i];
            if (item is null || item.Ref?.Type == "manual")
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "invalid_reference", "ref is { type: \"character\", id } or { type: \"statblock\", slug }; manual entries have their own route.", $"{prefix}ref"));
            }

            if (await AppendResolvedAsync(document, NextSlot, item, prefix, userId, appDb, rulesDb, books, log, ct) is { } refused)
            {
                return Refusal(refused);
            }
        }

        return await SaveAddedAsync(row, document, userId, appDb, rulesDb, books, logs, ct);
    }

    /// <summary>
    /// Resolves one non-manual add request (AD-11) and appends its <c>count</c> slots, or returns the refusal and
    /// discards the entire uncommitted document on refusal.
    /// </summary>
    private static async Task<ErrorEnvelope?> AppendResolvedAsync(
        JsonObject document, Func<int> nextSlot, AddCombatantRequest item, string fieldPrefix, Guid userId,
        AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books, ILogger log, CancellationToken ct)
    {
        var combatants = document["combatants"]!.AsArray();
        var refField = $"{fieldPrefix}ref";
        var count = item.Count ?? 1;
        if (count is < 1 or > MaxCount)
        {
            return new ErrorEnvelope("invalid_count", $"count is 1-{MaxCount}; got {count}.", $"{fieldPrefix}count");
        }

        var rollRef = ToRollRef(item.Ref);
        if (rollRef is null)
        {
            return new ErrorEnvelope(
                "invalid_reference", "ref is { type: \"character\", id }, { type: \"statblock\", slug } or { type: \"manual\" }.", refField);
        }

        var (profile, resolveError) = await CombatantResolver.ResolveAsync(rollRef, refField, userId, appDb, rulesDb, books, log, ct);
        if (profile is null)
        {
            return resolveError!.Code == "reference_unresolved"
                ? new ErrorEnvelope("unresolved_reference", resolveError.Message, refField)
                : resolveError;
        }

        if (profile.Characteristics.W is not { } max)
        {
            return new ErrorEnvelope(
                "absent-characteristic", $"{profile.Ref.Name} has no Wounds characteristic, so there is no maximum to track.", refField);
        }

        var stored = ToStoredRef(item.Ref!);
        if (rollRef.Kind == "character")
        {
            var isNpc = await appDb.Characters.AsNoTracking().AnyAsync(c => c.Id == rollRef.Id && c.OwnerId == userId && c.Kind == "npc", ct);
            var already = combatants.OfType<JsonObject>().Any(c =>
                c["ref"] is JsonObject r && r["type"]?.GetValue<string>() == "character"
                && string.Equals(r["id"]?.GetValue<string>(), stored["id"]!.GetValue<string>(), StringComparison.OrdinalIgnoreCase));
            if (!isNpc && already)
            {
                return new ErrorEnvelope("already_in_encounter", $"{profile.Ref.Name} is already in this encounter.", refField);
            }

            if (!isNpc && count > 1)
            {
                return new ErrorEnvelope("invalid_count", $"{profile.Ref.Name} is a player character and joins once; count must be 1.", $"{fieldPrefix}count");
            }
        }

        var baseLabel = EncounterNumbering.BaseName(string.IsNullOrWhiteSpace(item.Label) ? profile.Ref.Name : item.Label);
        for (var n = 0; n < count; n++)
        {
            string label;
            try
            {
                label = EncounterNumbering.Allocate(document, baseLabel);
            }
            catch (OverflowException)
            {
                return new ErrorEnvelope("invalid_count", "No more numbers are available for this name.", $"{fieldPrefix}count");
            }

            // Unset initiative sorts last, so a real combatant is appended; entering Run fills it in.
            combatants.Add(new JsonObject
            {
                ["id"] = $"c{nextSlot()}",
                ["label"] = label,
                ["baseName"] = baseLabel,
                ["ref"] = ToStoredRef(item.Ref!),
                ["wounds"] = new JsonObject { ["current"] = profile.State?.Wounds ?? max, ["max"] = max },
                ["conditions"] = new JsonArray(),
                ["criticalValue"] = 0,
                ["notes"] = "",
                ["initiative"] = null,
            });
        }

        return null;
    }

    private static async Task<Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        SaveAddedAsync(EncounterDocument row, JsonObject document, Guid userId, AppDbContext appDb, RulesDbContext rulesDb,
            IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        if (Check(document) is { } error)
        {
            return TypedResults.BadRequest(error);
        }

        row.SchemaVersion = EncounterSchemaValidator.CurrentVersion;
        row.Document = document.ToJsonString();
        row.UpdatedUtc = DateTime.UtcNow;
        switch (await DocumentGuards.SaveAsync(appDb, row, null, ct))
        {
            case SaveOutcome.Gone:
                return TypedResults.NotFound(NotFoundError);
            case SaveOutcome.Conflict:
                return TypedResults.Conflict(DocumentGuards.EditConflict);
        }

        return TypedResults.Ok(await ProjectAsync(row, document, userId, appDb, rulesDb, books, logs, ct));
    }

    // ---- POST /{id}/damage ----------------------------------------------------------------------

    private static async Task<Results<Ok<DamageResultDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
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
            return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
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

        if (RollRefOf(slot["ref"]!.AsObject()) is not { } slotRef)
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "manual_combatant", $"{slot["label"]!.GetValue<string>()} is a manual entry with no Toughness Bonus or armour. Edit its wounds directly instead.",
                "combatantId"));
        }

        var (profile, _) = await CombatantResolver.ResolveAsync(
            slotRef, "ref", userId, appDb, rulesDb, books, logs.CreateLogger(nameof(EncounterEndpoints)), ct);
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

        var label = slot["label"]!.GetValue<string>();
        var location = request.IgnoreArmour ? null : request.Location!.Trim();
        if (location is not null)
        {
            var results = await HitLocationsAsync(rulesDb, profile.HitLocationTableCode, ct);
            var match = results.FirstOrDefault(r => string.Equals(r, location, StringComparison.OrdinalIgnoreCase));
            if (match is null)
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "unknown_location", $"'{location}' is not a hit location for {label}: {string.Join(", ", results)}.", "location"));
            }

            location = match;
        }

        var armour = location is null ? 0 : AttackDamage.EffectiveArmourPoints(HitLocation.ArmourAt(location, profile.Armour), request.Unarmed);
        var wounds = slot["wounds"]!.AsObject();
        var result = DamageApplication.Apply(amount, toughnessBonus, armour, wounds["current"]!.GetValue<int>());

        wounds["current"] = result.WoundsAfter;
        if (result.CriticalOffered)
        {
            slot["criticalValue"] = result.CriticalValue;
        }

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

        row.SchemaVersion = EncounterSchemaValidator.CurrentVersion;
        row.Document = document.ToJsonString();
        row.UpdatedUtc = DateTime.UtcNow;
        switch (await DocumentGuards.SaveAsync(appDb, row, null, ct))
        {
            case SaveOutcome.Gone:
                return TypedResults.NotFound(NotFoundError);
            case SaveOutcome.Conflict:
                return TypedResults.Conflict(DocumentGuards.EditConflict);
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

    internal static async Task<EncounterResponseDto> ProjectAsync(
        EncounterDocument row, JsonObject document, Guid userId, AppDbContext appDb, RulesDbContext rulesDb,
        IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        var log = logs.CreateLogger(nameof(EncounterEndpoints));
        var resolutions = new Dictionary<string, CombatantResolutionDto>();
        var details = new Dictionary<string, StatBlockDetailDto?>();
        var tables = new Dictionary<string, List<WFRP.Api.Data.Rules.Entities.RandomTableEntry>>();

        foreach (var slot in document["combatants"]!.AsArray().OfType<JsonObject>())
        {
            var wounds = slot["wounds"]!.AsObject();
            var woundState = WoundState.Classify(wounds["current"]!.GetValue<int>(), wounds["max"]!.GetValue<int>()).ToString();
            var reference = slot["ref"]!.AsObject();
            if (RollRefOf(reference) is not { } rollRef)
            {
                resolutions[slot["id"]!.GetValue<string>()] = new CombatantResolutionDto(
                    "manual", null, null, null, null, null, null, null, woundState, null);
                continue;
            }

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

            if (!tables.TryGetValue(profile.HitLocationTableCode, out var entries))
            {
                entries = tables[profile.HitLocationTableCode] = await MechanicsTables.EntriesAsync(rulesDb, profile.HitLocationTableCode, null, ct);
            }

            var hitLocations = entries.Select(e => e.Result).Distinct().ToList();
            var hitLocationTable = entries
                .Select(e => new HitLocationRowDto(e.RollMin, e.RollMax, e.Result, HitLocation.ArmourAt(e.Result, profile.Armour),
                    DamageApplication.Soak(profile.Characteristics.TB ?? 0, HitLocation.ArmourAt(e.Result, profile.Armour))))
                .ToList();

            resolutions[slot["id"]!.GetValue<string>()] = new CombatantResolutionDto(
                "resolved", profile.Ref.Kind, profile.Ref.Name, rollRef, profile.Sheet, detail,
                detail is not null && !books.IsUnrestricted && !books.BookCodes.Contains(detail.Book) ? detail.Book : null,
                profile.State is { } s ? new CharacterStateDto(s.Fortune, s.Fate, s.Insanity) : null,
                woundState, null, hitLocations, profile.HitLocationTableCode, hitLocationTable,
                profile.Characteristics.SB is { } sb ? AttackDamage.UnarmedDamage(sb) : null,
                profile.Weapons.Any(w => w.Natural), profile.Characteristics.TB);
        }

        return new EncounterResponseDto(row.Id, EncounterSchemaValidator.CurrentVersion, row.Name, document, resolutions, row.CreatedUtc, row.UpdatedUtc, row.Version);
    }

    private static async Task<IReadOnlyList<string>> HitLocationsAsync(RulesDbContext db, string tableCode, CancellationToken ct) =>
        (await MechanicsTables.EntriesAsync(db, tableCode, null, ct)).Select(e => e.Result).Distinct().ToList();

    // ---- helpers --------------------------------------------------------------------------------

    internal static readonly ErrorEnvelope NotFoundError = new("encounter_not_found", "No such encounter.", null);

    /// <summary>The server-built write pipeline for documents it assembles itself (schema, then invariants).</summary>
    internal static ErrorEnvelope? Check(JsonObject document)
    {
        using var parsed = JsonDocument.Parse(document.ToJsonString());
        return EncounterSchemaValidator.Validate(parsed.RootElement)
            ?? EncounterInvariants.Validate(parsed.RootElement).FirstOrDefault();
    }

    /// <summary>
    /// The one encounter read seam (story 29b): a row from a newer deploy is refused
    /// (<c>document_from_newer_version</c>); a stale row is migrated up in memory and re-validated against
    /// the current schema. A migration that throws or yields an invalid document is
    /// <c>encounter_migration_failed</c>, never a 500 and never a silent drop.
    /// </summary>
    internal static bool TryRead(EncounterDocument row, [NotNullWhen(true)] out JsonObject? document, out ErrorEnvelope? error) =>
        DocumentGuards.TryRead(
            "encounter", row.SchemaVersion, row.Document, EncounterSchemaValidator.CurrentVersion,
            EncounterMigrations.Migrate, EncounterSchemaValidator.Validate, "encounter_migration_failed", out document, out error);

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

    /// <summary>Stored <c>{ type, id|slug }</c> -> roll wire <c>{ kind, id|slug }</c>. A non-GUID character id
    /// maps to an empty Guid, which resolves to nothing (unresolved), never an exception. A manual ref has
    /// nothing to roll against: null.</summary>
    internal static RollRef? RollRefOf(JsonObject reference) => reference["type"]!.GetValue<string>() switch
    {
        "character" => new RollRef("character", Guid.TryParse(reference["id"]!.GetValue<string>(), out var id) ? id : Guid.Empty, null),
        "statblock" => new RollRef("statBlock", null, reference["slug"]!.GetValue<string>()),
        _ => null,
    };

    private static string? MissingIdOf(JsonObject reference) => reference["type"]!.GetValue<string>() switch
    {
        "character" => reference["id"]!.GetValue<string>(),
        "statblock" => reference["slug"]!.GetValue<string>(),
        _ => null,
    };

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
