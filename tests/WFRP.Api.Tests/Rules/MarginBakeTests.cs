using Microsoft.EntityFrameworkCore;
using MarginBake;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Filtering;
using Xunit;

namespace WFRP.Api.Tests.Rules;

/// <summary>
/// Story 21's build-tool test (Code Map/Tasks: "a focused test for MarginBake against a small
/// fixture sqlite"): every non-<c>Benchmark</c> row gets baked, the <c>Benchmark</c> row stays
/// <c>null</c>, and a printed magic-weapon caveat bakes to <c>0.0</c> with no simulation run.
/// </summary>
public class MarginBakeTests
{
    private sealed class UnrestrictedBooks : IBookFilter
    {
        public bool IsUnrestricted => true;
        public IReadOnlyList<int> BookIds => [];
        public IReadOnlyList<string> BookCodes => [];
        public bool ExplicitlyEmpty => false;
        public string CacheKey => "all";
    }

    // Pooling=false -- a pooled (disposed-but-not-closed) SQLite connection would otherwise keep
    // the temp file locked past this test's cleanup, and Microsoft.Data.Sqlite's pool is
    // process-wide, so clearing it here would disrupt unrelated SQLite tests running concurrently.
    private static RulesDbContext Open(string path) => new(
        new DbContextOptionsBuilder<RulesDbContext>().UseSqlite($"Data Source={path};Pooling=false").Options,
        new UnrestrictedBooks());

    [Fact]
    public async Task RunAsync_BakesEveryRowExceptBenchmark_AndSkipsSimulationForMagicWeaponCaveat()
    {
        var path = Path.Combine(Path.GetTempPath(), $"marginbake-test-{Guid.NewGuid():N}.sqlite");
        try
        {
            using (var db = Open(path))
            {
                await db.Database.EnsureCreatedAsync();
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"INSERT INTO SourceBook (Id, Code, Title, Description) VALUES (1, 'TEST', 'Test Book', NULL)");

                await InsertStatBlock(db, id: 1, slug: "soldier", name: "Soldier", kind: "Benchmark", printed: null);
                await InsertCharacteristics(db, statBlockId: 1, ws: 35, ag: 30, sb: 3, tb: 3, w: 12, a: 1);

                await InsertStatBlock(db, id: 2, slug: "rat", name: "Rat", kind: "Creature", printed: "Average");
                await InsertCharacteristics(db, statBlockId: 2, ws: 20, ag: 20, sb: 1, tb: 1, w: 4, a: 1);

                await InsertStatBlock(db, id: 3, slug: "ghost", name: "Ghost", kind: "Creature",
                    printed: "Hard (Impossible without a magic weapon or spells)");
                await InsertCharacteristics(db, statBlockId: 3, ws: 30, ag: 30, sb: 3, tb: 3, w: 10, a: 1);
            }

            var report = await MarginBaker.RunAsync(path);

            Assert.Equal(2, report.Baked); // rat + ghost -- soldier (Benchmark) doesn't duel itself

            using var verify = Open(path);
            var soldier = await verify.StatBlocks.SingleAsync(s => s.Slug == "soldier");
            var rat = await verify.StatBlocks.SingleAsync(s => s.Slug == "rat");
            var ghost = await verify.StatBlocks.SingleAsync(s => s.Slug == "ghost");

            Assert.Null(soldier.SlaughterMarginComputed);
            Assert.NotNull(rat.SlaughterMarginComputed);
            Assert.Equal(0.0, ghost.SlaughterMarginComputed);

            // MarginBake never writes SlaughterMarginPrinted -- an explicit spec boundary.
            Assert.Equal("Average", rat.SlaughterMarginPrinted);
            Assert.Equal("Hard (Impossible without a magic weapon or spells)", ghost.SlaughterMarginPrinted);
        }
        finally
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
    }

    [Fact]
    public async Task RunAsync_ReportsNotPassed_WhenComputedLabelMissesThePrintedOneByMoreThanOneStep()
    {
        var path = Path.Combine(Path.GetTempPath(), $"marginbake-test-{Guid.NewGuid():N}.sqlite");
        try
        {
            using (var db = Open(path))
            {
                await db.Database.EnsureCreatedAsync();
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"INSERT INTO SourceBook (Id, Code, Title, Description) VALUES (1, 'TEST', 'Test Book', NULL)");

                await InsertStatBlock(db, id: 1, slug: "soldier", name: "Soldier", kind: "Benchmark", printed: null);
                await InsertCharacteristics(db, statBlockId: 1, ws: 35, ag: 30, sb: 3, tb: 3, w: 12, a: 1);

                // A near-defenceless rat will lose almost every duel against the soldier (computed
                // label near "Very Easy"/"Easy"), but is printed as the far end of the scale --
                // more than one step away, so this row alone drives the pass rate to 0%.
                await InsertStatBlock(db, id: 2, slug: "rat", name: "Rat", kind: "Creature", printed: "Impossible");
                await InsertCharacteristics(db, statBlockId: 2, ws: 5, ag: 5, sb: 1, tb: 1, w: 1, a: 1);
            }

            var report = await MarginBaker.RunAsync(path);

            Assert.Equal(1, report.GradedCount);
            Assert.Equal(0, report.WithinOneStep);
            Assert.False(report.Passed);
        }
        finally
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
    }

    private static Task<int> InsertStatBlock(RulesDbContext db, int id, string slug, string name, string kind, string? printed) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO StatBlock (Id, Slug, Name, Kind, HitLocationTableCode, SlaughterMarginPrinted, SourceBookId)
            VALUES ({id}, {slug}, {name}, {kind}, '', {printed}, 1)
            """);

    private static Task<int> InsertCharacteristics(RulesDbContext db, int statBlockId, int ws, int ag, int sb, int tb, int w, int a) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO StatBlockCharacteristics (StatBlockId, WS, Ag, SB, TB, W, A)
            VALUES ({statBlockId}, {ws}, {ag}, {sb}, {tb}, {w}, {a})
            """);

    private static StatBlockWeapon Carried(string damage, bool natural = false, bool unarmed = false, string? overrideDamage = null) =>
        new() { Weapon = new Weapon { Class = "Melee", DamageFormula = damage, Natural = natural, Unarmed = unarmed }, DamageFormula = overrideDamage };

    [Fact]
    public void ToCombatant_ClawsOnly_AttacksButCannotParry()
    {
        var c = MarginBaker.ToCombatant(new StatBlock { Weapons = [Carried("SB", natural: true)] }, new Dictionary<string, RandomTable>());

        Assert.Equal("SB", c.DamageFormula);
        Assert.False(c.CanParry);
    }

    [Fact]
    public void ToCombatant_UsesThePrintedOverride_AndTheUnarmedRowIsUnarmed()
    {
        var horns = MarginBaker.ToCombatant(
            new StatBlock { Weapons = [Carried("SB", natural: true, overrideDamage: "SB-1")] }, new Dictionary<string, RandomTable>());
        var unarmed = MarginBaker.ToCombatant(
            new StatBlock { Weapons = [Carried("SB-4", unarmed: true)] }, new Dictionary<string, RandomTable>());

        Assert.Equal("SB-1", horns.DamageFormula);
        Assert.Null(unarmed.DamageFormula);
        Assert.False(unarmed.CanParry);
    }
}
