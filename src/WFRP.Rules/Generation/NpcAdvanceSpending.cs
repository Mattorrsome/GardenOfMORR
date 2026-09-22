using WFRP.Rules.Advancement;

namespace WFRP.Rules.Generation;

/// <summary>NPC auto-advance-spend: fills each <see cref="AdvanceKey"/> to its ceiling in
/// the fixed enum-declared order (<c>WS BS S T Ag Int WP Fel A W M Mag</c>), never touching
/// the xp ledger. Deterministic and testable -- any legal spend is legal (Design Notes);
/// this is one implementation default, not the only correct order.</summary>
public static class NpcAdvanceSpending
{
    public static IReadOnlyDictionary<AdvanceKey, int> Spend(CareerScheme scheme, int targetAdvanceCount)
    {
        var result = new Dictionary<AdvanceKey, int>();
        var remaining = targetAdvanceCount;

        foreach (var key in Enum.GetValues<AdvanceKey>())
        {
            if (remaining <= 0)
            {
                break;
            }

            var ceiling = scheme.CeilingFor(key);
            var step = AdvanceKeys.StepFor(key);
            var stepsAvailable = ceiling / step;
            var stepsTaken = Math.Min(stepsAvailable, remaining);

            if (stepsTaken <= 0)
            {
                continue;
            }

            result[key] = stepsTaken * step;
            remaining -= stepsTaken;
        }

        return result;
    }
}
