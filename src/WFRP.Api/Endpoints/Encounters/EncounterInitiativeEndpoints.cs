using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Combat;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Encounters;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Endpoints.Roll;
using WFRP.Api.Filtering;
using WFRP.Rules.Dice;

namespace WFRP.Api.Endpoints.Encounters;

using Reply = Results<Ok<EncounterResponseDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>;

public sealed record EncounterModeRequest(string? Mode, Dictionary<string, int>? Initiatives);

public sealed record SetInitiativeRequest(int? Initiative);

/// <summary>
/// Encounter redesign slice 1: Edit/Run mode, starting combat, and initiative changes. Each route reads the
/// owner's document, mutates it through <see cref="EncounterInitiative"/>, then runs the same
/// schema + invariants check and If-Match-guarded save as the whole-document PUT.
/// </summary>
public static class EncounterInitiativeEndpoints
{
    internal const int MaxInitiative = 999;

    public static void MapEncounterInitiativeEndpoints(this RouteGroupBuilder group)
    {
        group.MapPost("/{id:guid}/mode", ModeAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapPost("/{id:guid}/start", StartAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapPost("/{id:guid}/end", EndAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapPut("/{id:guid}/combatants/{combatantId}/initiative", SetInitiativeAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
        group.MapPost("/{id:guid}/combatants/{combatantId}/initiative/fortune", FortuneAsync).AddEndpointFilter<AntiforgeryEndpointFilter>();
    }

    private static Task<Reply> ModeAsync(Guid id, EncounterModeRequest request, HttpContext ctx, AppDbContext appDb,
        RulesDbContext rulesDb, IBookFilter books, IDieSource dice, ILoggerFactory logs, CancellationToken ct) =>
        MutateAsync(id, ctx, appDb, rulesDb, books, logs, ct, async (document, userId) =>
        {
            if (request.Mode is not ("edit" or "run"))
            {
                return TypedResults.BadRequest(new ErrorEnvelope("invalid_mode", "mode is \"edit\" or \"run\".", "mode"));
            }

            document["mode"] = request.Mode;
            if (request.Mode == "edit")
            {
                return null;
            }

            var profiles = await ResolveAllAsync(document, userId, appDb, rulesDb, books, logs, ct);
            var agility = AgilityOf(profiles);

            foreach (var (combatantId, value) in request.Initiatives ?? [])
            {
                if (EncounterInitiative.SlotOf(document, combatantId) is null)
                {
                    return CombatantNotFound(combatantId, $"initiatives.{combatantId}");
                }

                if (value is < 0 or > MaxInitiative)
                {
                    return InvalidInitiative(value, $"initiatives.{combatantId}");
                }

                EncounterInitiative.Place(document, combatantId, value, agility, dice);
            }

            var playersRoll = await appDb.AppUsers.Where(u => u.Id == userId).Select(u => u.PlayersRollInitiative).SingleOrDefaultAsync(ct);
            HashSet<Guid> npcs = playersRoll
                ? await appDb.Characters.AsNoTracking().Where(c => c.OwnerId == userId && c.Kind == "npc").Select(c => c.Id).ToHashSetAsync(ct)
                : [];

            // In array order, so each roll slots in among those already placed; unrolled ones stay last.
            foreach (var combatantId in EncounterInitiative.Unset(document))
            {
                if (profiles.GetValueOrDefault(combatantId) is not { Characteristics.Ag: { } ag }
                    || (playersRoll && RefOf(document, combatantId) is { Kind: "character", Id: { } characterId } && !npcs.Contains(characterId)))
                {
                    continue; // manual, unresolved, no Ag, or a player rolls it at the table
                }

                EncounterInitiative.Roll(document, combatantId, ag, agility, dice);
            }

            return document["phase"]!.GetValue<string>() == "combat" ? InitiativeRequired(document) : null;
        });

    private static Task<Reply> StartAsync(Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
        IBookFilter books, ILoggerFactory logs, CancellationToken ct) =>
        MutateAsync(id, ctx, appDb, rulesDb, books, logs, ct, (document, _) =>
        {
            if (document["phase"]!.GetValue<string>() != "setup")
            {
                return Task.FromResult<Reply?>(TypedResults.BadRequest(
                    new ErrorEnvelope("already_started", "This encounter's combat has already started.", "phase")));
            }

            if (InitiativeRequired(document) is { } missing)
            {
                return Task.FromResult<Reply?>(missing);
            }

            EncounterInitiative.Start(document);
            return Task.FromResult<Reply?>(null);
        });

    private static Task<Reply> EndAsync(Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
        IBookFilter books, ILoggerFactory logs, CancellationToken ct) =>
        MutateAsync(id, ctx, appDb, rulesDb, books, logs, ct, (document, _) =>
        {
            if (document["mode"]!.GetValue<string>() != "run" || document["phase"]!.GetValue<string>() != "combat")
            {
                return Task.FromResult<Reply?>(TypedResults.BadRequest(new ErrorEnvelope("not_in_combat", "Combat isn't running.", "phase")));
            }

            EncounterInitiative.End(document);
            return Task.FromResult<Reply?>(null);
        });

    private static Task<Reply> SetInitiativeAsync(Guid id, string combatantId, SetInitiativeRequest request, HttpContext ctx,
        AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books, IDieSource dice, ILoggerFactory logs, CancellationToken ct) =>
        MutateAsync(id, ctx, appDb, rulesDb, books, logs, ct, async (document, userId) =>
        {
            if (request.Initiative is not { } value || value is < 0 or > MaxInitiative)
            {
                return InvalidInitiative(request.Initiative, "initiative");
            }

            if (EncounterInitiative.SlotOf(document, combatantId) is null)
            {
                return CombatantNotFound(combatantId);
            }

            var profiles = await ResolveAllAsync(document, userId, appDb, rulesDb, books, logs, ct);
            EncounterInitiative.Place(document, combatantId, value, AgilityOf(profiles), dice);
            return null;
        });

    private static Task<Reply> FortuneAsync(Guid id, string combatantId, HttpContext ctx, AppDbContext appDb,
        RulesDbContext rulesDb, IBookFilter books, IDieSource dice, ILoggerFactory logs, CancellationToken ct) =>
        MutateAsync(id, ctx, appDb, rulesDb, books, logs, ct, async (document, userId) =>
        {
            if (EncounterInitiative.SlotOf(document, combatantId) is not { } slot)
            {
                return CombatantNotFound(combatantId);
            }

            var profiles = await ResolveAllAsync(document, userId, appDb, rulesDb, books, logs, ct);
            if (slot["initiative"] is null || RefOf(document, combatantId)?.Kind != "character" || profiles.GetValueOrDefault(combatantId) is null)
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "fortune_not_applicable", "Only a character with an initiative can spend Fortune on it.", "combatantId"));
            }

            var d10 = dice.Roll(10);
            if (slot["initiative"]!.GetValue<int>() + d10 > MaxInitiative)
            {
                return InvalidInitiative(slot["initiative"]!.GetValue<int>() + d10, "initiative");
            }

            EncounterInitiative.Fortune(document, combatantId, d10, AgilityOf(profiles), dice);
            return null;
        });

    // ---- shared ---------------------------------------------------------------------------------

    /// <summary>Owner-scoped read, the route's change (or its refusal), then the PUT's check and If-Match save.</summary>
    private static async Task<Reply> MutateAsync(Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb,
        IBookFilter books, ILoggerFactory logs, CancellationToken ct, Func<JsonObject, Guid, Task<Reply?>> change)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var row = await appDb.Encounters.FirstOrDefaultAsync(e => e.Id == id && e.OwnerId == userId, ct);
        if (row is null)
        {
            return TypedResults.NotFound(EncounterEndpoints.NotFoundError);
        }

        if (!EncounterEndpoints.TryRead(row, out var document, out var readError))
        {
            return readError!.Code == DocumentGuards.NewerVersionCode ? TypedResults.Conflict(readError) : TypedResults.BadRequest(readError);
        }

        if (await change(document, userId) is { } refused)
        {
            return refused;
        }

        if (EncounterEndpoints.Check(document) is { } error)
        {
            return TypedResults.BadRequest(error);
        }

        row.SchemaVersion = EncounterSchemaValidator.CurrentVersion;
        row.Document = document.ToJsonString();
        row.UpdatedUtc = DateTime.UtcNow;

        return await DocumentGuards.SaveAsync(appDb, row, DocumentGuards.IfMatch(ctx), ct) switch
        {
            SaveOutcome.Saved => TypedResults.Ok(await EncounterEndpoints.ProjectAsync(row, document, userId, appDb, rulesDb, books, logs, ct)),
            SaveOutcome.Gone => TypedResults.NotFound(EncounterEndpoints.NotFoundError),
            _ => TypedResults.Conflict(DocumentGuards.EditConflict),
        };
    }

    /// <summary>Each non-manual combatant's resolved profile (null when its referent no longer resolves).</summary>
    private static async Task<Dictionary<string, CombatProfile?>> ResolveAllAsync(JsonObject document, Guid userId,
        AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books, ILoggerFactory logs, CancellationToken ct)
    {
        var log = logs.CreateLogger(nameof(EncounterInitiativeEndpoints));
        var byRef = new Dictionary<RollRef, CombatProfile?>();
        var profiles = new Dictionary<string, CombatProfile?>();
        foreach (var slot in document["combatants"]!.AsArray().OfType<JsonObject>())
        {
            if (EncounterEndpoints.RollRefOf(slot["ref"]!.AsObject()) is not { } rollRef)
            {
                continue;
            }

            if (!byRef.TryGetValue(rollRef, out var profile))
            {
                profile = byRef[rollRef] = (await CombatantResolver.ResolveAsync(rollRef, "ref", userId, appDb, rulesDb, books, log, ct)).Profile;
            }

            profiles[slot["id"]!.GetValue<string>()] = profile;
        }

        return profiles;
    }

    private static Dictionary<string, int?> AgilityOf(Dictionary<string, CombatProfile?> profiles) =>
        profiles.ToDictionary(p => p.Key, p => p.Value?.Characteristics.Ag);

    private static RollRef? RefOf(JsonObject document, string combatantId) =>
        EncounterEndpoints.RollRefOf(EncounterInitiative.SlotOf(document, combatantId)!["ref"]!.AsObject());

    private static Reply? InitiativeRequired(JsonObject document)
    {
        var missing = EncounterInitiative.Unset(document);
        if (missing.Count == 0)
        {
            return null;
        }

        return TypedResults.BadRequest(new ErrorEnvelope(
            "initiative_required", $"Every combatant needs an initiative before combat runs; unset: {string.Join(", ", missing)}.",
            string.Join(",", missing)));
    }

    private static Reply CombatantNotFound(string combatantId, string field = "combatantId") => TypedResults.NotFound(new ErrorEnvelope(
        "combatant_not_found", $"This encounter has no combatant '{combatantId}'.", field));

    internal static Reply InvalidInitiative(int? value, string field) => TypedResults.BadRequest(new ErrorEnvelope(
        "invalid_initiative", $"initiative is a whole number from 0 to {MaxInitiative}; got {value?.ToString() ?? "nothing"}.", field));
}
