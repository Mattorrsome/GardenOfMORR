namespace WFRP.Rules.Derived;

/// <summary>What a talent adds to the Starting Profile: a profile key (<c>WS</c> … <c>Fel</c>,
/// <c>W</c>, <c>M</c>) and the amount.</summary>
public sealed record ProfileBonus(string Characteristic, int Bonus);

/// <summary>A talent a character holds, with the document's free-text provenance.</summary>
public sealed record HeldTalent(string Slug, string? Source);

/// <summary>
/// Talents that "modify your starting profile" -- Coolheaded, Hardy, Very Strong and the rest
/// (2026-11-17). Starting = the rolled profile plus their bonuses, computed and never stored, so
/// removing the talent removes the bonus. Current = Starting + advances, as ever.
/// </summary>
public static class StartingProfile
{
    /// <summary>The bonuses the held talents grant, each talent counted once however many rows or
    /// times it is held. A talent that came with a bestiary entry (any <c>statblock:</c> row) grants
    /// nothing, even if also held from another source: the entry's printed profile already includes it.</summary>
    public static IReadOnlyList<(string TalentSlug, ProfileBonus Bonus)> BonusesFor(
        IEnumerable<HeldTalent> held, IReadOnlyDictionary<string, IReadOnlyList<ProfileBonus>> catalog)
    {
        var rows = held.ToList();
        var printed = rows.Where(t => t.Source?.StartsWith("statblock:", StringComparison.Ordinal) == true)
            .Select(t => t.Slug).ToHashSet(StringComparer.Ordinal);
        return [.. rows.Select(t => t.Slug)
            .Where(slug => !printed.Contains(slug))
            .Distinct(StringComparer.Ordinal)
            .SelectMany(slug => catalog.GetValueOrDefault(slug, []).Select(b => (slug, b)))];
    }

    /// <summary>The Starting Profile: each bonus added to its key. A null (absent) characteristic stays null.</summary>
    public static IReadOnlyDictionary<string, int?> Apply(IReadOnlyDictionary<string, int?> baseProfile, IEnumerable<ProfileBonus> bonuses)
    {
        var starting = new Dictionary<string, int?>(baseProfile);
        foreach (var b in bonuses)
        {
            if (starting.GetValueOrDefault(b.Characteristic) is int value)
            {
                starting[b.Characteristic] = value + b.Bonus;
            }
        }

        return starting;
    }
}
