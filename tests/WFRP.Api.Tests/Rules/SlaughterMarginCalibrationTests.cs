using Microsoft.EntityFrameworkCore;
using MarginBake;
using WFRP.Api.Data.Rules;
using WFRP.Api.Filtering;
using WFRP.Api.Tests.Infrastructure;
using WFRP.Rules.Simulation;
using Xunit;

namespace WFRP.Api.Tests.Rules;

/// <summary>
/// Story 20's build gate (`rules-engine.md` §5 "Acceptance criterion"), read-only since story 21:
/// the simulator must reproduce every corpus row's printed Slaughter Margin within one difficulty
/// step for at least 80% of them, reported beside the null-model baseline. The enforcement itself
/// now lives in `MarginBake`, run by `build.py` before `rules.sqlite` is written (AD-8) -- this
/// test only reads the values it already baked, straight off the shipped
/// <see cref="RulesDbArtifact.Path"/>, and re-derives the same pass rate as a fast CI signal. No
/// <see cref="IDieSource"/>, no <c>RunMonteCarlo</c>, no <c>Combatant</c> construction here.
/// </summary>
public class SlaughterMarginCalibrationTests
{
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

        var corpus = await db.StatBlocks.Where(s => s.SlaughterMarginPrinted != null).ToListAsync();
        Assert.NotEmpty(corpus);

        var results = new List<(string Expected, string Actual)>();
        var mismatches = new List<string>();

        foreach (var block in corpus)
        {
            var printed = block.SlaughterMarginPrinted!;
            var expected = SlaughterMargin.RequiresMagicalWeapon(printed) ? "Impossible" : MarginBaker.ExpectedLabel(printed);

            // Baked by MarginBake during the build (story 21) -- every printed row is baked, never
            // skipped, so a null here means the build gate itself did not run, not a data gap.
            Assert.True(block.SlaughterMarginComputed.HasValue, $"{block.Name}: SlaughterMarginComputed was not baked");
            var actual = SlaughterMargin.MapToLabel(block.SlaughterMarginComputed!.Value);

            results.Add((expected, actual));
            if (!MarginBaker.WithinOneStep(expected, actual))
            {
                mismatches.Add($"{block.Name}: expected {expected}, got {actual}");
            }
        }

        var withinOneStep = results.Count(r => MarginBaker.WithinOneStep(r.Expected, r.Actual));
        var passRate = (double)withinOneStep / corpus.Count;

        // Null-model baselines -- the 80% figure carries no information without these beside it.
        var modalLabel = results.Select(r => r.Expected).GroupBy(l => l).OrderByDescending(g => g.Count()).First().Key;
        var modalBaseline = results.Count(r => MarginBaker.WithinOneStep(r.Expected, modalLabel)) / (double)corpus.Count;
        var averageBaseline = results.Count(r => MarginBaker.WithinOneStep(r.Expected, "Average")) / (double)corpus.Count;

        var report =
            $"Calibration: {withinOneStep}/{corpus.Count} ({passRate:P1}) within one step. " +
            $"Null models -- constant-Average: {averageBaseline:P1}, corpus-modal ({modalLabel}): {modalBaseline:P1}." +
            (mismatches.Count > 0 ? " Misses: " + string.Join("; ", mismatches) : "");

        // Printed unconditionally, per the story's task: the 80% pass rate carries no information
        // without the null-model baseline beside it, pass or fail.
        Console.WriteLine(report);

        Assert.True(passRate >= 0.80, report);
    }
}
