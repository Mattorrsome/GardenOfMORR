using WFRP.Rules.Dice;

namespace WFRP.Rules.Combat;

/// <summary>One slot in the initiative order. <paramref name="Initiative"/> null = not yet rolled;
/// <paramref name="Agility"/> null = manual entry (no Agility to break ties with).</summary>
public sealed record InitiativeEntry(int? Initiative, int? Agility);

public static class Initiative
{
    /// <summary>Initiative = Agility + d10.</summary>
    public static (int D10, int Total) Roll(int agility, IDieSource dice)
    {
        var d10 = dice.Roll(10);
        return (d10, agility + d10);
    }

    /// <summary>Index at which <paramref name="entry"/> goes in <paramref name="ordered"/> (already sorted,
    /// not containing the entry). Ties: higher Agility, then a d10 roll-off, then existing entries stay first.</summary>
    public static int InsertionIndex(IReadOnlyList<InitiativeEntry> ordered, InitiativeEntry entry, IDieSource dice)
    {
        var i = 0;
        while (i < ordered.Count && Beats(ordered[i], entry, dice))
        {
            i++;
        }

        return i;
    }

    private static bool Beats(InitiativeEntry existing, InitiativeEntry entry, IDieSource dice)
    {
        if (existing.Initiative != entry.Initiative)
        {
            return (existing.Initiative ?? int.MinValue) > (entry.Initiative ?? int.MinValue);
        }

        if (existing.Agility is not { } a)
        {
            return entry.Agility is null; // both manual: stable; combatant beats manual
        }

        if (entry.Agility is not { } b)
        {
            return true;
        }

        if (a != b)
        {
            return a > b;
        }

        while (true)
        {
            var mine = dice.Roll(10);
            var theirs = dice.Roll(10);
            if (mine != theirs)
            {
                return theirs > mine;
            }
        }
    }
}
