using WFRP.Rules.Dice;

namespace WFRP.Rules.Simulation;

/// <summary>The result of a Monte Carlo run: the soldier's win rate, the median round count to
/// resolution, and the seed threaded through unchanged -- `WFRP.Rules` never generates or owns a
/// seed (AD-2); it only carries the caller's value back out so the follow-up endpoint (DW-61) can
/// record it against the run.</summary>
public sealed record MonteCarloResult(double WinRate, int MedianRounds, int Seed);

/// <summary>
/// CAP-15's computed Slaughter Margin: the `Impossible` structural check, the Monte Carlo runner,
/// and the win-rate-to-label mapping (`rules-engine.md` §5).
/// </summary>
public static class SlaughterMargin
{
    private const string MagicWeaponCaveat = "Impossible without a magic weapon or spells";

    /// <summary>
    /// True iff the creature's printed margin carries the exact magic-weapon caveat text -- the
    /// only structural `Impossible` detection this story implements (no schema field, no
    /// special-rule slug; the 85-row corpus is the only source for this text today).
    /// </summary>
    public static bool RequiresMagicalWeapon(string? slaughterMarginPrinted) =>
        slaughterMarginPrinted is not null && slaughterMarginPrinted.Contains(MagicWeaponCaveat, StringComparison.Ordinal);

    public static MonteCarloResult RunMonteCarlo(Combatant soldier, Combatant creature, int iterations, int seed, IDieSource dice)
    {
        ArgumentOutOfRangeException.ThrowIfLessThanOrEqual(iterations, 0);

        var wins = 0;
        var rounds = new int[iterations];
        for (var i = 0; i < iterations; i++)
        {
            var outcome = DuelSimulator.RunDuel(soldier, creature, dice);
            if (outcome.Winner == Winner.Soldier)
            {
                wins++;
            }

            rounds[i] = outcome.Rounds;
        }

        Array.Sort(rounds);
        var medianRounds = rounds[rounds.Length / 2];

        return new MonteCarloResult((double)wins / iterations, medianRounds, seed);
    }

    /// <summary>
    /// Win-rate thresholds, descending -- the soldier's win rate against the creature. Tunable
    /// constants (the book only states qualitative signatures per label), retuned against
    /// `SlaughterMarginCalibrationTests`'s 80% gate, never book-given numbers.
    /// </summary>
    private static readonly (double MinWinRate, string Label)[] Thresholds =
    [
        (0.99, "Very Easy"),
        (0.90, "Easy"),
        (0.65, "Routine"),
        (0.40, "Average"),
        (0.15, "Challenging"),
        (0.02, "Hard"),
        (0.001, "Very Hard"),
    ];

    public static string MapToLabel(double winRate)
    {
        foreach (var (minWinRate, label) in Thresholds)
        {
            if (winRate >= minWinRate)
            {
                return label;
            }
        }

        return "Impossible";
    }
}
