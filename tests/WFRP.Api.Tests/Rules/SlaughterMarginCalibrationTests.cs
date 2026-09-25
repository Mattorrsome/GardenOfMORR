using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Filtering;
using WFRP.Api.Tests.Infrastructure;
using WFRP.Rules.Derived;
using WFRP.Rules.Dice;
using WFRP.Rules.Simulation;
using Xunit;

namespace WFRP.Api.Tests.Rules;

/// <summary>
/// Story 20's build gate (`rules-engine.md` §5 "Acceptance criterion"): the simulator must
/// reproduce every corpus row's printed Slaughter Margin within one difficulty step for at least
/// 80% of them, reported beside the null-model baseline. Reads the real seeded <c>rules.sqlite</c>
/// directly -- <see cref="RulesDbContext"/> is a standalone SQLite artifact (the same
/// <c>OpenReadOnly</c> pattern as <c>RulesDbContextTests</c>), so this needs no Postgres container.
/// </summary>
public class SlaughterMarginCalibrationTests
{
    private static readonly string[] LabelOrder =
        ["Very Easy", "Easy", "Routine", "Average", "Challenging", "Hard", "Very Hard", "Impossible"];

    /// <summary>Same shape as <c>WFRP.Rules.Tests.FixedSeedDieSource</c> -- duplicated here because
    /// this test project doesn't reference the Rules test project.</summary>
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

    private static RulesDbContext OpenReadOnly() => new(
        new DbContextOptionsBuilder<RulesDbContext>()
            .UseSqlite($"Data Source={RulesDbArtifact.Path};Mode=ReadOnly")
            .Options,
        new UnrestrictedBooks());

    [Fact]
    public async Task Corpus_ReproducesPrintedMargins_WithinOneStep_ForAtLeast80Percent()
    {
        using var db = OpenReadOnly();

        var soldierBlock = await LoadForCombatAsync(db).SingleAsync(s => s.Kind == "Benchmark");
        var hitLocationTables = await db.RandomTables.Include(t => t.Entries).ToDictionaryAsync(t => t.Code);
        var soldier = ToCombatant(soldierBlock, hitLocationTables);

        var corpus = await LoadForCombatAsync(db).Where(s => s.SlaughterMarginPrinted != null).ToListAsync();
        Assert.NotEmpty(corpus);

        var dice = new FixedSeedDieSource(seed: 20260925);
        var results = new List<(string Expected, string Actual)>();
        var mismatches = new List<string>();

        foreach (var creatureBlock in corpus)
        {
            var printed = creatureBlock.SlaughterMarginPrinted!;
            var requiresMagicalWeapon = SlaughterMargin.RequiresMagicalWeapon(printed);
            var expected = requiresMagicalWeapon ? "Impossible" : ExpectedLabel(printed);

            string actual;
            if (requiresMagicalWeapon)
            {
                actual = "Impossible";
            }
            else
            {
                var creature = ToCombatant(creatureBlock, hitLocationTables);
                var result = SlaughterMargin.RunMonteCarlo(soldier, creature, iterations: 10_000, seed: 20260925, dice);
                actual = SlaughterMargin.MapToLabel(result.WinRate);
            }

            results.Add((expected, actual));
            if (!WithinOneStep(expected, actual))
            {
                mismatches.Add($"{creatureBlock.Name}: expected {expected}, got {actual}");
            }
        }

        var withinOneStep = results.Count(r => WithinOneStep(r.Expected, r.Actual));
        var passRate = (double)withinOneStep / corpus.Count;

        // Null-model baselines -- the 80% figure carries no information without these beside it.
        var modalLabel = results.Select(r => r.Expected).GroupBy(l => l).OrderByDescending(g => g.Count()).First().Key;
        var modalBaseline = results.Count(r => WithinOneStep(r.Expected, modalLabel)) / (double)corpus.Count;
        var averageBaseline = results.Count(r => WithinOneStep(r.Expected, "Average")) / (double)corpus.Count;

        var report =
            $"Calibration: {withinOneStep}/{corpus.Count} ({passRate:P1}) within one step. " +
            $"Null models -- constant-Average: {averageBaseline:P1}, corpus-modal ({modalLabel}): {modalBaseline:P1}." +
            (mismatches.Count > 0 ? " Misses: " + string.Join("; ", mismatches) : "");

        // Printed unconditionally, per the story's task: the 80% pass rate carries no information
        // without the null-model baseline beside it, pass or fail.
        Console.WriteLine(report);

        Assert.True(passRate >= 0.80, report);
    }

    private static IQueryable<StatBlock> LoadForCombatAsync(RulesDbContext db) => db.StatBlocks
        .Include(s => s.Characteristics)
        .Include(s => s.Skills).ThenInclude(sk => sk.Skill)
        .Include(s => s.Weapons).ThenInclude(w => w.Weapon)
        .Include(s => s.Armour);

    private static string ExpectedLabel(string printed) => printed.Split('(')[0].Trim();

    private static bool WithinOneStep(string a, string b) =>
        Math.Abs(Array.IndexOf(LabelOrder, a) - Array.IndexOf(LabelOrder, b)) <= 1;

    /// <summary>
    /// Resolves a <see cref="StatBlock"/> into the DB-free <see cref="Combatant"/>
    /// <c>WFRP.Rules</c> needs (AD-1). Attack weapon = best-damage melee weapon carried (unarmed
    /// if none); Parry available iff any melee weapon is carried; Dodge Blow available iff the
    /// skill is trained.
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

    /// <summary>Maps a hit-location table's result text to the armour it draws on. Wings have no
    /// `APWing` column in the data model -- treated as Arms (the closest analogue); only the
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
