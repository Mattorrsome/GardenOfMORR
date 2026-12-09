using System.Text.Json;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Characters;
using WFRP.Api.Combat;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Endpoints.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules;
using WFRP.Rules.Combat;
using WFRP.Rules.Derived;
using WFRP.Rules.Dice;
using WFRP.Rules.Generation;
using WFRP.Rules.Insanity;
using WFRP.Rules.Simulation;
using WFRP.Rules.Tests;
using RulesEntry = WFRP.Rules.Generation.RandomTableEntry;

namespace WFRP.Api.Endpoints.Roll;

// ---- Requests ---------------------------------------------------------------------------------
// Every die a route rolls can instead be supplied by the GM (decided 2026-10-01): `roll`,
// `attackRoll`, `damageDice[]`, `confirmRolls[]`, `dice[]`. A supplied value replaces the roll; it is
// never re-rolled and never adjusted.

/// <summary>A combatant reference: <c>{ kind: "character", id }</c> or <c>{ kind: "statBlock", slug }</c>.</summary>
public sealed record RollRef(string? Kind, Guid? Id, string? Slug);

public sealed record TestSpec(int Target, int Modifier = 0);

/// <summary>Exactly one of <c>expression</c>, <c>test</c>, <c>tableCode</c>.</summary>
public sealed record RollRequest(
    string? Expression = null, int[]? Dice = null, TestSpec? Test = null,
    string? TableCode = null, string? Column = null, int? Roll = null);

public sealed record AttackRequest(
    RollRef? AttackerRef = null, string? WeaponSlug = null, int Modifier = 0, RollRef? TargetRef = null,
    int? TargetWoundsRemaining = null, bool TargetHelpless = false,
    int? AttackRoll = null, int[]? DamageDice = null, int[]? ConfirmRolls = null,
    bool Aim = false, bool Charge = false, bool CalledShot = false, string? CalledLocation = null);

public sealed record HitLocationRequest(string? TableCode = null, int? AttackRoll = null);

public sealed record CriticalRequest(string? Location = null, int CriticalValue = 0, bool SuddenDeath = false, int? Roll = null);

public sealed record InsanityRollRequest(int? Roll = null);

public sealed record FearRequest(RollRef? TargetRef = null, string? Kind = null, int Modifier = 0, int? Roll = null);

public sealed record SkillTestRequest(
    RollRef? SubjectRef = null, string? SkillSlug = null, string? Specialisation = null, string? Difficulty = null, int? Roll = null);

// ---- Responses: full working, raw ints (padding/00 display is the client's, rules-engine.md:177)

public sealed record ExpressionRollDto(string Expression, IReadOnlyList<int> Dice, int Total);

public sealed record TestRollDto(int Roll, int Target, bool Success, int Degrees);

public sealed record TableRollDto(
    string RequestedCode, string RolledCode, string? Column, string DieExpression,
    IReadOnlyList<int> Dice, int Roll, string Result, string? ResultRef);

public sealed record CombatantDto(string Kind, string Ref, string Name);

public sealed record AttackWeaponDto(string? Slug, string Name, string? Class, string? DamageFormula, IReadOnlyList<string> Qualities);

public sealed record FuryConfirmDto(int Roll, bool Passed);

public sealed record AttackHitDto(
    int LocationRoll, string? Location, string TableCode, string? CriticalLocation,
    bool Unarmed, int FlatDamage, IReadOnlyList<int> DamageDice, IReadOnlyList<FuryConfirmDto> FuryConfirms,
    int? HelplessBonusDie, int DamageBeforeReduction,
    int? TargetToughnessBonus, int? ArmourPoints, int? EffectiveArmourPoints, int? DamageAfterReduction,
    bool CriticalOffered, int? CriticalValue, bool CalledShot);

public sealed record AttackRollDto(
    CombatantDto Attacker, CombatantDto? Defender, AttackWeaponDto Weapon, string Characteristic,
    int AttackRoll, int Target, bool Success, int Degrees, bool AutoHit, bool Hit, AttackHitDto? HitResult, int Modifier);

public sealed record SkillTestRollDto(
    CombatantDto Subject, string Skill, string Characteristic, bool Trained, string Difficulty, int Modifier,
    int Roll, int Target, bool Success, int Degrees);

public sealed record HitLocationRollDto(string TableCode, int? AttackRoll, int LocationRoll, string Location, string? CriticalLocation);

public sealed record CriticalRollDto(
    int Roll, int CriticalValue, int EffectNumber, string? Location, string? CriticalLocation,
    string? EffectText, bool? IsPermanent, bool SuddenDeath, bool? Dead, int InsanityPointOffered);

public sealed record InsanityRollDto(int Roll, string Name, string? Slug, string? Description);

public sealed record FearRollDto(
    CombatantDto Subject, string Kind, int Roll, int Target, bool Success, int Degrees,
    bool? Frightened, bool? Terrified, int InsanityPointOffered, bool? BreakingPointOffered, bool RetryAllowed);

/// <summary>
/// CAP-14 (story 26): seven stateless roll routes. Each handler loads data, projects it to
/// primitives, calls <c>WFRP.Rules</c>, and shapes the full working -- no arithmetic here (AD-13),
/// nothing written anywhere (offers, never applied), refusals as the AD-3 envelope. Authenticated;
/// no antiforgery filter because nothing is written (the `/api/npcs/generate` precedent).
/// </summary>
public static class RollEndpoints
{
    private const string CriticalHitsTable = "WFRPCore:6-3";
    private const string InsanitiesTable = "WFRPCore:9-1";

    private static readonly string[] HitLocationTables =
        ["OWB:AP-1", "OWB:AP-2", "OWB:AP-3", "OWB:AP-4", "OWB:AP-5", "OWB:AP-6"];

    public static void MapRollEndpoints(this IEndpointRouteBuilder app)
    {
        var roll = app.MapGroup("/api/roll").RequireAuthorization();

        roll.MapPost("/", RollAsync);
        roll.MapPost("/attack", AttackAsync);
        roll.MapPost("/hit-location", HitLocationAsync);
        roll.MapPost("/critical", CriticalAsync);
        roll.MapPost("/insanity", InsanityAsync);
        roll.MapPost("/fear", FearAsync);
        roll.MapPost("/skill-test", SkillTestAsync);
    }

    // ---- POST /api/roll/skill-test --------------------------------------------------------

    private static async Task<Results<Ok<SkillTestRollDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        SkillTestAsync(SkillTestRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext db, IBookFilter books,
            IDieSource dice, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        if (OutOfRange(request.Roll, 100, "roll") is { } badRoll)
        {
            return TypedResults.BadRequest(badRoll);
        }

        var difficultyText = request.Difficulty ?? "average";
        if (!Enum.TryParse<Difficulty>(difficultyText, ignoreCase: true, out var difficulty)
            || !Enum.GetNames<Difficulty>().Contains(difficultyText, StringComparer.OrdinalIgnoreCase)) // IsDefined alone accepts "3"
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "invalid_difficulty", $"'{difficultyText}' is not a difficulty (veryEasy, easy, routine, average, challenging, hard, veryHard).", "difficulty"));
        }

        var (subject, error) = await CombatantResolver.ResolveAsync(request.SubjectRef, "subjectRef", userId, appDb, db, books,
            logs.CreateLogger(nameof(RollEndpoints)), ct);
        if (subject is null)
        {
            return error!.Code switch
            {
                "reference_unresolved" => TypedResults.NotFound(error),
                DocumentGuards.NewerVersionCode => TypedResults.Conflict(error),
                _ => TypedResults.BadRequest(error),
            };
        }

        // (Slug, Specialisation, Name, Characteristic, EffectiveValue) of every skill the subject holds.
        IEnumerable<(string Slug, string? Spec, string Name, string Characteristic, int? Value)> held = subject.Sheet is { } sheet
            ? sheet.Skills.Select(s => (s.Slug, s.Specialisation, s.Name, s.Characteristic, s.EffectiveValue))
            : ((await StatBlockDetails.LoadIgnoringFilterAsync(db, subject.Ref.Ref, ct))?.Skills ?? [])
                .Select(s => (s.Slug, s.Specialisation, s.Name, s.Characteristic, s.EffectiveValue));

        var modifier = Difficulties.Modifier(difficulty);
        var rolled = request.Roll ?? dice.Roll(100);
        var spec = request.Specialisation;
        var matches = held.Where(s => s.Slug == request.SkillSlug && string.Equals(s.Spec, spec, StringComparison.OrdinalIgnoreCase)).ToList();

        Result<TestResult> result;
        string name, characteristic;
        bool trained;
        if (matches.Count > 0)
        {
            var h = matches[0];
            (name, characteristic, trained) = (h.Name, h.Characteristic, true);
            result = SkillTest.Test(h.Value, SkillType.Basic, isTrained: true, modifier, rolled);
        }
        else
        {
            var skill = await db.Skills.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(s => s.Slug == request.SkillSlug, ct);
            if (skill is null)
            {
                return TypedResults.NotFound(new ErrorEnvelope(
                    "skill_not_found", $"No skill '{request.SkillSlug}'.", "skillSlug"));
            }

            (name, characteristic, trained) = (skill.Name, skill.Characteristic, false);
            var type = skill.Type == "Basic" ? SkillType.Basic : SkillType.Advanced;
            result = SkillTest.Test(
                TestTotalsInput.Characteristics(subject.Characteristics).GetValueOrDefault(skill.Characteristic),
                type, isTrained: false, modifier, rolled);
        }

        if (!result.IsSuccess)
        {
            return TypedResults.BadRequest(ToError(result.Refusal!));
        }

        var t = result.Value;
        return TypedResults.Ok(new SkillTestRollDto(
            subject.Ref, SkillNames.SkillName(name, spec), characteristic, trained,
            char.ToLowerInvariant(difficulty.ToString()[0]) + difficulty.ToString()[1..], modifier,
            t.Roll, t.Target, t.Success, t.Degrees));
    }

    // ---- POST /api/roll -------------------------------------------------------------------

    private static async Task<Results<Ok<ExpressionRollDto>, Ok<TestRollDto>, Ok<TableRollDto>, BadRequest<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnprocessableEntity<ErrorEnvelope>>>
        RollAsync(RollRequest request, RulesDbContext db, IDieSource dice, CancellationToken ct)
    {
        var modes = new object?[] { request.Expression, request.Test, request.TableCode }.Count(m => m is not null);
        if (modes != 1)
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "invalid_roll_request", "Send exactly one of expression, test or tableCode.", null));
        }

        if (request.Expression is { } expression)
        {
            try
            {
                var rolled = DieExpression.Evaluate(expression, new PresetDieSource(dice, any: request.Dice));
                return TypedResults.Ok(new ExpressionRollDto(expression, rolled.Dice, rolled.Total));
            }
            catch (FormatException ex)
            {
                return TypedResults.BadRequest(new ErrorEnvelope("invalid_expression", ex.Message, "expression"));
            }
            catch (PresetDieOutOfRangeException ex)
            {
                return TypedResults.BadRequest(new ErrorEnvelope("invalid_die_value", ex.Message, "dice"));
            }
        }

        if (request.Test is { } test)
        {
            if (OutOfRange(request.Roll, 100, "roll") is { } bad)
            {
                return TypedResults.BadRequest(bad);
            }

            var result = SkillTest.Test(test.Target, SkillType.Basic, isTrained: true, test.Modifier, request.Roll ?? dice.Roll(100));
            return result.IsSuccess
                ? TypedResults.Ok(ToTest(result.Value))
                : TypedResults.BadRequest(ToError(result.Refusal!));
        }

        // ---- table roll: honours the book filter (only the rule-named tables are exempt) ----
        var code = request.TableCode!;
        var (table, why) = await TablesEndpoints.FindAsync(db, code, ct);
        if (table is null)
        {
            return TypedResults.NotFound(new ErrorEnvelope("table_not_found", $"No random table '{code}': {why}", "tableCode"));
        }

        var rolledTable = table;
        if (table.Entries.Count == 0 && table.SupersededBy is { } successorId)
        {
            // The one stub case (WFRPCore:11-1 -> OWB:2-1): roll the successor, show both codes.
            // Fetched across the filter exactly as TablesEndpoints does for the same seam.
            rolledTable = await db.RandomTables.IgnoreQueryFilters().Include(t => t.Entries)
                .FirstAsync(t => t.Id == successorId, ct);
        }

        if (rolledTable.DieExpression is null)
        {
            return TypedResults.UnprocessableEntity(new ErrorEnvelope(
                "table_is_lookup", $"{rolledTable.Code} is a lookup table, not a roll table -- look it up instead.", "tableCode"));
        }

        var columns = rolledTable.Entries.Select(e => e.ColumnKey).Distinct().ToList();
        if (request.Column is null ? columns.Any(c => c is not null) : !columns.Contains(request.Column))
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "invalid_column", $"{rolledTable.Code} columns: {string.Join(", ", columns.Select(c => c ?? "(none)"))}.", "column"));
        }

        var entries = rolledTable.Entries.Where(e => e.ColumnKey == request.Column).OrderBy(e => e.RollMin).ToList();
        IReadOnlyList<int> diceShown;
        int total;
        if (request.Roll is { } supplied)
        {
            (diceShown, total) = ([supplied], supplied);
        }
        else
        {
            var rolled = DieExpression.Evaluate(rolledTable.DieExpression, dice);
            (diceShown, total) = (rolled.Dice, rolled.Total);
        }

        var resultText = RandomTableRoll.TryResolve(Project(entries), total);
        if (resultText is null)
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "roll_out_of_range", $"{total} is not on {rolledTable.Code} ({rolledTable.DieExpression}).", "roll"));
        }

        return TypedResults.Ok(new TableRollDto(
            table.Code, rolledTable.Code, request.Column, rolledTable.DieExpression, diceShown, total, resultText,
            entries.First(e => e.Result == resultText).ResultRef));
    }

    // ---- POST /api/roll/attack ------------------------------------------------------------

    private static async Task<Results<Ok<AttackRollDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        AttackAsync(AttackRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext db, IBookFilter books,
            IDieSource dieSource, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        if (OutOfRange(request.AttackRoll, 100, "attackRoll") is { } badRoll)
        {
            return TypedResults.BadRequest(badRoll);
        }

        var log = logs.CreateLogger(nameof(RollEndpoints));
        var (attacker, attackerError) = await CombatantResolver.ResolveAsync(request.AttackerRef, "attackerRef", userId, appDb, db, books, log, ct);
        if (attacker is null)
        {
            return attackerError!.Code switch
            {
                "reference_unresolved" => TypedResults.NotFound(attackerError),
                DocumentGuards.NewerVersionCode => TypedResults.Conflict(attackerError),
                _ => TypedResults.BadRequest(attackerError),
            };
        }

        CombatProfile? defender = null;
        if (request.TargetRef is not null)
        {
            (defender, var defenderError) = await CombatantResolver.ResolveAsync(request.TargetRef, "targetRef", userId, appDb, db, books, log, ct);
            if (defender is null)
            {
                return defenderError!.Code switch
                {
                    "reference_unresolved" => TypedResults.NotFound(defenderError),
                    DocumentGuards.NewerVersionCode => TypedResults.Conflict(defenderError),
                    _ => TypedResults.BadRequest(defenderError),
                };
            }
        }

        CombatWeapon? weapon = null;
        if (request.WeaponSlug is { } slug)
        {
            weapon = attacker.Weapons.FirstOrDefault(w => w.Slug == slug);
            if (weapon is null)
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "weapon_not_carried", $"{attacker.Ref.Name} does not carry '{slug}'.", "weaponSlug"));
            }
        }

        var usesBs = AttackResolution.UsesBallisticSkill(weapon?.Class);
        var tableCode = defender?.HitLocationTableCode ?? CombatantResolver.CharacterHitLocationTable;
        var bands = (await MechanicsTables.EntriesAsync(db, tableCode, null, ct))
            .Select(e => new HitLocationBand(
                e.RollMin, e.RollMax, defender is null ? 0 : HitLocation.ArmourAt(e.Result, defender.Armour), e.Result))
            .ToList();

        var attackRoll = request.AttackRoll ?? dieSource.Roll(100);
        var dice = new PresetDieSource(dieSource, new Dictionary<int, IReadOnlyList<int>>
        {
            [10] = request.DamageDice ?? [],
            [100] = request.ConfirmRolls ?? [],
        });

        Result<AttackWorking> result;
        try
        {
            result = AttackResolution.Resolve(
                usesBs ? attacker.Characteristics.BS : attacker.Characteristics.WS, request.Modifier, attackRoll, bands,
                weapon?.DamageFormula, attacker.Characteristics.SB ?? 0, defender?.Characteristics.TB,
                request.TargetHelpless, defender is null ? null : request.TargetWoundsRemaining, dice,
                new AttackOptions(request.Aim, request.Charge, request.CalledShot, request.CalledLocation), usesBs);
        }
        catch (PresetDieOutOfRangeException ex)
        {
            return TypedResults.BadRequest(new ErrorEnvelope("invalid_die_value", ex.Message, "damageDice"));
        }

        if (!result.IsSuccess)
        {
            return TypedResults.BadRequest(ToError(result.Refusal!));
        }

        var working = result.Value;
        var h = working.HitResult;
        return TypedResults.Ok(new AttackRollDto(
            attacker.Ref, defender?.Ref,
            new AttackWeaponDto(weapon?.Slug, weapon?.Name ?? "Unarmed", weapon?.Class, weapon?.DamageFormula, weapon?.Qualities ?? []),
            usesBs ? "BS" : "WS", working.Test.Roll, working.Test.Target, working.Test.Success, working.Test.Degrees,
            working.AutoHit, working.Hit,
            h is null ? null : new AttackHitDto(
                h.LocationRoll, h.Location, tableCode, h.Location is null ? null : CriticalHits.CriticalLocation(h.Location),
                h.IsUnarmed, h.FlatDamage, h.Fury.DamageDice, [.. h.Fury.Confirms.Select(c => new FuryConfirmDto(c.Roll, c.Passed))],
                h.HelplessBonusDie, h.DamageBeforeReduction,
                defender?.Characteristics.TB, defender is null ? null : h.ArmourPoints,
                defender is null ? null : h.EffectiveArmourPoints, h.DamageAfterReduction,
                h.IsCritical, h.CriticalValue, h.CalledShot),
            working.Modifier));
    }

    // ---- POST /api/roll/hit-location ------------------------------------------------------

    private static async Task<Results<Ok<HitLocationRollDto>, BadRequest<ErrorEnvelope>>>
        HitLocationAsync(HitLocationRequest request, RulesDbContext db, IDieSource dice, CancellationToken ct)
    {
        if (request.TableCode is not { } code || !HitLocationTables.Contains(code))
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "not_a_hit_location_table", $"'{request.TableCode}' is not a hit-location table ({string.Join(", ", HitLocationTables)}).", "tableCode"));
        }

        if (OutOfRange(request.AttackRoll, 100, "attackRoll") is { } bad)
        {
            return TypedResults.BadRequest(bad);
        }

        // An attack roll is reversed (never a second roll); without one, the d100 IS the location roll.
        var locationRoll = request.AttackRoll is { } attackRoll ? HitLocation.ReverseRoll(attackRoll) : dice.Roll(100);
        var location = RandomTableRoll.Resolve(Project(await MechanicsTables.EntriesAsync(db, code, null, ct)), locationRoll);
        return TypedResults.Ok(new HitLocationRollDto(code, request.AttackRoll, locationRoll, location, CriticalHits.CriticalLocation(location)));
    }

    // ---- POST /api/roll/critical ----------------------------------------------------------

    private static async Task<Results<Ok<CriticalRollDto>, BadRequest<ErrorEnvelope>>>
        CriticalAsync(CriticalRequest request, RulesDbContext db, IDieSource dice, CancellationToken ct)
    {
        if (OutOfRange(request.Roll, 100, "roll") is { } bad)
        {
            return TypedResults.BadRequest(bad);
        }

        var criticalLocation = request.Location is { } loc ? CriticalHits.CriticalLocation(loc) : null;
        if (criticalLocation is null && !request.SuddenDeath)
        {
            return TypedResults.BadRequest(new ErrorEnvelope(
                "invalid_location", $"'{request.Location}' maps to no critical-effect table (Arm, Leg, Head, Body, Wing).", "location"));
        }

        var roll = request.Roll ?? dice.Roll(100);
        var column = Project(await MechanicsTables.EntriesAsync(db, CriticalHitsTable, CriticalHits.Table63Column(request.CriticalValue), ct));
        var effect = CriticalHits.CriticalEffectNumber(request.CriticalValue, column, roll);
        if (!effect.IsSuccess)
        {
            return TypedResults.BadRequest(ToError(effect.Refusal!));
        }

        // Sudden Death ignores the Critical Effect entirely (Combat.md:315), so no text is read.
        var row = request.SuddenDeath || criticalLocation is null
            ? null
            : await MechanicsTables.CriticalEffectAsync(db, criticalLocation, effect.Value, ct);

        return TypedResults.Ok(new CriticalRollDto(
            roll, request.CriticalValue, effect.Value, request.Location, criticalLocation,
            row?.Text, row?.IsPermanent, request.SuddenDeath,
            request.SuddenDeath ? CriticalHits.SuddenDeath(request.CriticalValue, effect.Value) : null,
            CriticalHits.InsanityPointsGained(isCritical: true)));
    }

    // ---- POST /api/roll/insanity ----------------------------------------------------------

    private static async Task<Results<Ok<InsanityRollDto>, BadRequest<ErrorEnvelope>>>
        InsanityAsync(InsanityRollRequest? request, RulesDbContext db, IDieSource dice, CancellationToken ct)
    {
        if (OutOfRange(request?.Roll, 100, "roll") is { } bad)
        {
            return TypedResults.BadRequest(bad);
        }

        var roll = request?.Roll ?? dice.Roll(100);
        var entries = await MechanicsTables.EntriesAsync(db, InsanitiesTable, null, ct);
        var name = RandomTableRoll.Resolve(Project(entries), roll);
        var slug = entries.First(e => e.Result == name).ResultRef;
        var insanity = slug is null ? null : await MechanicsTables.InsanityAsync(db, slug, ct);
        return TypedResults.Ok(new InsanityRollDto(roll, insanity?.Name ?? name, slug, insanity?.Description));
    }

    // ---- POST /api/roll/fear --------------------------------------------------------------

    private static async Task<Results<Ok<FearRollDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound<ErrorEnvelope>, UnauthorizedHttpResult>>
        FearAsync(FearRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext db, IBookFilter books,
            IDieSource dice, ILoggerFactory logs, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return TypedResults.Unauthorized();
        }

        if (request.Kind is not ("fear" or "terror"))
        {
            return TypedResults.BadRequest(new ErrorEnvelope("invalid_kind", "kind is fear or terror.", "kind"));
        }

        if (OutOfRange(request.Roll, 100, "roll") is { } bad)
        {
            return TypedResults.BadRequest(bad);
        }

        var (subject, error) = await CombatantResolver.ResolveAsync(request.TargetRef, "targetRef", userId, appDb, db, books,
            logs.CreateLogger(nameof(RollEndpoints)), ct);
        if (subject is null)
        {
            return error!.Code switch
            {
                "reference_unresolved" => TypedResults.NotFound(error),
                DocumentGuards.NewerVersionCode => TypedResults.Conflict(error),
                _ => TypedResults.BadRequest(error),
            };
        }

        var roll = request.Roll ?? dice.Roll(100);
        var willPower = subject.Characteristics.WP;
        if (request.Kind == "fear")
        {
            var fear = FearTerror.FearTest(willPower, request.Modifier, roll);
            if (!fear.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(fear.Refusal!));
            }

            var t = fear.Value;
            return TypedResults.Ok(new FearRollDto(
                subject.Ref, "fear", t.Roll, t.Target, t.Success, t.Degrees,
                Frightened: !t.Success, Terrified: null, InsanityPointOffered: 0, BreakingPointOffered: null, RetryAllowed: false));
        }

        var terror = FearTerror.TerrorTest(willPower, request.Modifier, roll);
        if (!terror.IsSuccess)
        {
            return TypedResults.BadRequest(ToError(terror.Refusal!));
        }

        var o = terror.Value;
        return TypedResults.Ok(new FearRollDto(
            subject.Ref, "terror", o.Test.Roll, o.Test.Target, o.Test.Success, o.Test.Degrees,
            Frightened: null, Terrified: o.Terrified, InsanityPointOffered: o.InsanityPointsGained,
            BreakingPointOffered: subject.InsanityPoints is { } ip
                ? InsanityPoints.IsBreakingPointOffered(ip, o.InsanityPointsGained)
                : null,
            RetryAllowed: o.Terrified));
    }


    /// <summary>Boundary validation of a GM-supplied die: it must be a face of that die.</summary>
    private static ErrorEnvelope? OutOfRange(int? value, int sides, string field) =>
        value is { } v && (v < 1 || v > sides)
            ? new ErrorEnvelope("invalid_die_value", $"{field} must be a d{sides} result (1-{sides}); got {v}.", field)
            : null;

    private static List<RulesEntry> Project(IEnumerable<Data.Rules.Entities.RandomTableEntry> entries) =>
        [.. entries.Select(e => new RulesEntry(e.RollMin, e.RollMax, e.Result))];

    private static TestRollDto ToTest(TestResult t) => new(t.Roll, t.Target, t.Success, t.Degrees);

    private static ErrorEnvelope ToError(RuleRefusal refusal) => new(refusal.Code, refusal.Message, refusal.Field);
}
