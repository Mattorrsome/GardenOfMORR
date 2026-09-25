using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Filtering;
using WFRP.Rules.Derived;
using WFRP.Rules.Dice;
using WFRP.Rules.Simulation;

[assembly: InternalsVisibleTo("WFRP.Api.Tests")]

namespace MarginBake;

/// <summary>Story 21's build gate report: same shape as
/// <c>SlaughterMarginCalibrationTests</c>'s old in-test report, now produced once, during the
/// build, against the values just baked.</summary>
public sealed record BakeReport(
    int Baked,
    int GradedCount,
    int WithinOneStep,
    double PassRate,
    double AverageBaseline,
    double ModalBaseline,
    string ModalLabel,
    IReadOnlyList<string> Mismatches)
{
    public bool Passed => PassRate >= 0.80;

    public string Summary =>
        $"Baked {Baked} stat block(s). Calibration: {WithinOneStep}/{GradedCount} " +
        $"({PassRate:P1}) within one step. " +
        $"Null models -- constant-Average: {AverageBaseline:P1}, " +
        $"corpus-modal ({ModalLabel}): {ModalBaseline:P1}." +
        (Mismatches.Count > 0 ? " Misses: " + string.Join("; ", Mismatches) : "");
}

/// <summary>
/// Runs story 20's Monte Carlo engine against every <see cref="StatBlock"/> in the sqlite at
/// <c>sqlitePath</c> (a writable connection against `build.py`'s temp file, before its atomic
/// rename), writes <c>SlaughterMarginComputed</c> directly via raw SQL (never <c>SaveChanges</c>,
/// which <see cref="RulesDbContext"/> always throws on -- AD-9), then grades the values it just
/// wrote as the real build gate.
/// </summary>
public static class MarginBaker
{
    /// <summary>Fixed, not time-based (story boundary): identical seed JSON always bakes a
    /// bit-identical artifact.</summary>
    private const int Seed = 20260925;
    private const int Iterations = 10_000;

    /// <summary>Internal (not private): shared verbatim with
    /// <c>SlaughterMarginCalibrationTests</c> via <c>InternalsVisibleTo</c> rather than
    /// duplicated -- the story's own "reuse verbatim, move don't reimplement" boundary.</summary>
    internal static readonly string[] LabelOrder =
        ["Very Easy", "Easy", "Routine", "Average", "Challenging", "Hard", "Very Hard", "Impossible"];

    /// <summary>Same shape as <c>WFRP.Rules.Tests.FixedSeedDieSource</c> -- duplicated here because
    /// this console project doesn't reference the Rules test project (same reasoning as the test
    /// this logic was moved out of).</summary>
    private sealed class FixedSeedDieSource(int seed) : IDieSource
    {
        private readonly Random _random = new(seed);

        public int Roll(int sides) => _random.Next(1, sides + 1);
    }

    private sealed class UnrestrictedBooks : IBookFilter
    {
        public bool IsUnrestricted => true;
        public IReadOnlyList<int> BookIds => [];
        public IReadOnlyList<string> BookCodes => [];
        public bool ExplicitlyEmpty => false;
        public string CacheKey => "all";
    }

    // Pooling=false: this is a one-shot CLI process that opens the file once and exits -- pooling
    // buys nothing, and a pooled (disposed-but-not-closed) connection otherwise leaves the sqlite
    // file's handle open after RunAsync returns, which is harmless for the real build (the process
    // exits right after) but breaks a same-process caller's ability to delete/rename the file
    // (e.g. a test that calls RunAsync directly, or build.py's own os.replace of a different path).
    private static RulesDbContext OpenWritable(string path) => new(
        new DbContextOptionsBuilder<RulesDbContext>()
            .UseSqlite($"Data Source={path};Pooling=false")
            .Options,
        new UnrestrictedBooks());

    private static IQueryable<StatBlock> LoadForCombat(RulesDbContext db) => db.StatBlocks
        .Include(s => s.Characteristics)
        .Include(s => s.Skills).ThenInclude(sk => sk.Skill)
        .Include(s => s.Weapons).ThenInclude(w => w.Weapon)
        .Include(s => s.Armour)
        .OrderBy(s => s.Id); // deterministic dice-consumption order -- bit-identical rebuilds

    public static async Task<BakeReport> RunAsync(string sqlitePath)
    {
        using var db = OpenWritable(sqlitePath);

        var hitLocationTables = await db.RandomTables.Include(t => t.Entries).ToDictionaryAsync(t => t.Code);
        var soldierBlock = await LoadForCombat(db).SingleAsync(s => s.Kind == "Benchmark");
        var soldier = ToCombatant(soldierBlock, hitLocationTables);

        var blocks = await LoadForCombat(db).Where(s => s.Kind != "Benchmark").ToListAsync();
        var dice = new FixedSeedDieSource(Seed);

        var baked = 0;
        var graded = new List<(string Expected, string Actual)>();
        var mismatches = new List<string>();

        foreach (var block in blocks)
        {
            double computed;
            if (SlaughterMargin.RequiresMagicalWeapon(block.SlaughterMarginPrinted))
            {
                computed = 0.0;
            }
            else
            {
                var creature = ToCombatant(block, hitLocationTables);
                var result = SlaughterMargin.RunMonteCarlo(soldier, creature, Iterations, Seed, dice);
                computed = result.WinRate;
            }

            await db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE StatBlock SET SlaughterMarginComputed = {computed} WHERE Id = {block.Id}");
            baked++;

            if (block.SlaughterMarginPrinted is { } printed)
            {
                var expected = SlaughterMargin.RequiresMagicalWeapon(printed) ? "Impossible" : ExpectedLabel(printed);
                var actual = SlaughterMargin.MapToLabel(computed);
                graded.Add((expected, actual));
                if (!WithinOneStep(expected, actual))
                {
                    mismatches.Add($"{block.Name}: expected {expected}, got {actual}");
                }
            }
        }

        // Mirrors the old test's `Assert.NotEmpty(corpus)` guard -- lost in the move to here, since
        // a vacuous 0-row "pass" would silently defeat the whole point of the build gate.
        if (graded.Count == 0)
        {
            throw new InvalidOperationException(
                "no stat blocks with a printed SlaughterMarginPrinted were found -- cannot run the calibration gate");
        }

        var withinOneStep = graded.Count(r => WithinOneStep(r.Expected, r.Actual));
        var passRate = (double)withinOneStep / graded.Count;
        var modalLabel = graded.Select(r => r.Expected).GroupBy(l => l).OrderByDescending(g => g.Count()).First().Key;
        var modalBaseline = graded.Count(r => WithinOneStep(r.Expected, modalLabel)) / (double)graded.Count;
        var averageBaseline = graded.Count(r => WithinOneStep(r.Expected, "Average")) / (double)graded.Count;

        return new BakeReport(
            Baked: baked,
            GradedCount: graded.Count,
            WithinOneStep: withinOneStep,
            PassRate: passRate,
            AverageBaseline: averageBaseline,
            ModalBaseline: modalBaseline,
            ModalLabel: modalLabel,
            Mismatches: mismatches);
    }

    internal static string ExpectedLabel(string printed) => printed.Split('(')[0].Trim();

    internal static bool WithinOneStep(string a, string b) =>
        Math.Abs(Array.IndexOf(LabelOrder, a) - Array.IndexOf(LabelOrder, b)) <= 1;

    /// <summary>
    /// Resolves a <see cref="StatBlock"/> into the DB-free <see cref="Combatant"/>
    /// <c>WFRP.Rules</c> needs (AD-1). Moved verbatim from
    /// <c>SlaughterMarginCalibrationTests.ToCombatant</c> (story 21). Attack weapon = best-damage
    /// melee weapon carried (unarmed if none); Parry available iff any melee weapon is carried;
    /// Dodge Blow available iff the skill is trained.
    /// </summary>
    private static Combatant ToCombatant(StatBlock block, IReadOnlyDictionary<string, RandomTable> hitLocationTables)
    {
        var c = block.Characteristics;
        var sb = c?.SB ?? 0;

        var bands = hitLocationTables.TryGetValue(block.HitLocationTableCode, out var table)
            ? table.Entries.Select(e => new HitLocationBand(e.RollMin, e.RollMax, ArmourAt(e.Result, block.Armour))).ToList()
            : [];

        var meleeWeapons = block.Weapons.Select(w => w.Weapon).Where(w => w.Class == "Melee").ToList();
        var bestWeapon = meleeWeapons
            .Select(w => (Weapon: w, Damage: Damage.EvaluateDamageFormula(w.DamageFormula, sb)))
            .OrderByDescending(x => x.Damage)
            .Select(x => x.Weapon)
            .FirstOrDefault();

        var dodgeBlow = block.Skills.FirstOrDefault(s => s.Skill.Slug == "dodge-blow");

        return new Combatant(
            WS: c?.WS,
            Ag: c?.Ag,
            SB: sb,
            TB: c?.TB ?? 0,
            MaxWounds: c?.W ?? 1,
            Attacks: c?.A ?? 1,
            DamageFormula: bestWeapon?.DamageFormula,
            HitLocations: bands,
            CanParry: meleeWeapons.Count > 0,
            DodgeBlowBonus: dodgeBlow?.Mastery);
    }

    /// <summary>Maps a hit-location table's result text to the armour it draws on. Moved verbatim
    /// from <c>SlaughterMarginCalibrationTests.ArmourAt</c> (story 21). Wings have no
    /// <c>APWing</c> column in the data model -- treated as Arms (the closest analogue); only the
    /// winged-creature tables (AP-2/4/6) ever reach this branch.</summary>
    private static int ArmourAt(string location, IReadOnlyList<StatBlockArmour> armour)
    {
        if (location.Contains("Head")) return armour.Sum(a => a.APHead);
        if (location.Contains("Wing")) return armour.Sum(a => a.APArms);
        if (location.Contains("Arm")) return armour.Sum(a => a.APArms);
        if (location.Contains("Body")) return armour.Sum(a => a.APBody);
        if (location.Contains("Leg")) return armour.Sum(a => a.APLegs);
        return 0;
    }
}
