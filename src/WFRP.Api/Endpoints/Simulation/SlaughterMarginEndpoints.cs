using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Combat;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Endpoints.Roll;
using WFRP.Api.Filtering;
using WFRP.Api.Generation;
using WFRP.Rules.Combat;
using WFRP.Rules.Dice;
using WFRP.Rules.Simulation;

namespace WFRP.Api.Endpoints.Simulation;

public sealed record SlaughterMarginRequest(Guid? CharacterId = null);

public sealed record SlaughterMarginDto(Guid CharacterId, string Label, double WinRate, int MedianRounds, int Iterations, int Seed);

/// <summary>
/// CAP-15 / DW-61 (story 29a): <c>POST /api/slaughter-margin { characterId }</c> -- the caller's own
/// character takes the creature slot against the Benchmark soldier, the same 10,000-duel Monte Carlo
/// MarginBake runs, on a fresh seed per request. No printed margin, so no <c>Impossible</c> caveat.
/// Nothing is written, so no antiforgery filter (the <c>/api/npcs/generate</c> precedent).
/// </summary>
public static class SlaughterMarginEndpoints
{
    private const int Iterations = 10_000; // MarginBaker's count

    public static void MapSlaughterMarginEndpoints(this IEndpointRouteBuilder app) =>
        app.MapPost("/api/slaughter-margin", RunAsync).RequireAuthorization().RequireRateLimiting("simulation");

    private static async Task<Results<Ok<SlaughterMarginDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        RunAsync(SlaughterMarginRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext db, IBookFilter books,
            IDieSource dieSource, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        var (profile, error) = await CombatantResolver.ResolveAsync(
            new RollRef("character", request.CharacterId, null), "characterId", userId, appDb, db, books,
            logs.CreateLogger(nameof(SlaughterMarginEndpoints)), ct);
        if (profile is null)
        {
            return error!.Code switch
            {
                "reference_unresolved" => TypedResults.NotFound(error),
                DocumentGuards.NewerVersionCode => TypedResults.Conflict(error),
                _ => TypedResults.BadRequest(error),
            };
        }

        var soldierBlock = await db.StatBlocks.IgnoreQueryFilters()
            .Include(s => s.Characteristics)
            .Include(s => s.Skills).ThenInclude(sk => sk.Skill)
            .Include(s => s.Weapons).ThenInclude(w => w.Weapon)
            .Include(s => s.Armour)
            .AsSplitQuery()
            .SingleAsync(s => s.Kind == "Benchmark", ct);
        var sc = soldierBlock.Characteristics;
        var soldier = Combatant.ForDuel(
            sc?.WS, sc?.Ag, sc?.SB, sc?.TB, sc?.W, sc?.A,
            soldierBlock.Weapons.Select(w => (w.Weapon.Class, w.Weapon.Unarmed ? null : w.DamageFormula ?? w.Weapon.DamageFormula, w.Weapon.Natural)),
            [.. soldierBlock.Armour.Select(a => new LocationArmour(a.APHead, a.APArms, a.APBody, a.APLegs))],
            await HitLocationsAsync(db, soldierBlock.HitLocationTableCode, ct),
            soldierBlock.Skills.FirstOrDefault(sk => sk.Skill.Slug == "dodge-blow")?.Mastery);

        var c = profile.Characteristics;
        var creature = Combatant.ForDuel(
            c.WS, c.Ag, c.SB, c.TB, c.W, c.A,
            profile.Weapons.Select(w => (w.Class, (string?)w.DamageFormula, w.Natural)),
            profile.Armour,
            await HitLocationsAsync(db, profile.HitLocationTableCode, ct),
            profile.Sheet?.Skills.FirstOrDefault(sk => sk.Slug == "dodge-blow")?.Mastery);

        // The seed is itself a roll on the request's die source, so a test's scripted source fixes it.
        var seed = dieSource.Roll(1_000_000_000);
        var result = SlaughterMargin.RunMonteCarlo(soldier, creature, Iterations, seed, new SeededDieSource(seed));

        return TypedResults.Ok(new SlaughterMarginDto(
            request.CharacterId!.Value, SlaughterMargin.MapToLabel(result.WinRate), result.WinRate, result.MedianRounds, Iterations, result.Seed));
    }

    private static async Task<List<(int, int, string)>> HitLocationsAsync(RulesDbContext db, string tableCode, CancellationToken ct) =>
        [.. (await MechanicsTables.EntriesAsync(db, tableCode, null, ct)).Select(e => (e.RollMin, e.RollMax, e.Result))];
}
