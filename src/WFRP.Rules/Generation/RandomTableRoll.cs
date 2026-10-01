namespace WFRP.Rules.Generation;

/// <summary>One row of a roll-range table (`data-model.md:134-138`): sex, race, and Tables
/// 2-2 through 2-5 all share this shape once the caller has already filtered to one race's
/// column. Never book content itself -- projected by the caller from `RandomTableEntry`
/// (`RandomTables.cs`, AD-1).</summary>
public sealed record RandomTableEntry(int RollMin, int RollMax, string Result);

/// <summary>The one resolver every roll-range table in the corpus shares
/// (`data-model.md:138`). A roll landing in no entry's range is data corruption, not a
/// game outcome -- it throws rather than returning a <see cref="Result{T}"/> refusal.</summary>
public static class RandomTableRoll
{
    public static string Resolve(IReadOnlyList<RandomTableEntry> entries, int roll) =>
        TryResolve(entries, roll) ?? throw new InvalidOperationException($"Roll {roll} matches no entry in this table.");

    /// <summary><see cref="Resolve"/> for a roll the caller did not produce (a GM-supplied value):
    /// <c>null</c> when it lands on no entry, so the boundary can refuse it.</summary>
    public static string? TryResolve(IReadOnlyList<RandomTableEntry> entries, int roll)
    {
        foreach (var entry in entries)
        {
            if (roll >= entry.RollMin && roll <= entry.RollMax)
            {
                return entry.Result;
            }
        }

        return null;
    }
}
