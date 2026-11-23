using WFRP.Rules.Derived;

namespace WFRP.Api.Characters;

/// <summary>One column of the Advancement profile table (advancement decided 2): Starting (the roll plus
/// Starting Profile talents), Advance (what the current career allows), Taken (total advance above Starting),
/// Current. Advance and Taken are null for SB, TB, IP and FP, which are never bought.</summary>
public sealed record ProfileRowDto(string Key, int? Starting, string? StartingNote, int? Advance, int? Taken, int? Current);

/// <summary>Builds the table's rows for a saved character or a draft (AD-13: the server projects, the client shows).</summary>
public static class ProfileTable
{
    private static readonly string[] Keys = ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel", "A", "W", "SB", "TB", "M", "Mag", "IP", "FP"];
    private static readonly HashSet<string> MainKeys = ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"];
    private static readonly HashSet<string> NeverBought = ["SB", "TB", "IP", "FP"];

    /// <param name="rolled">The rolled profile (<c>baseCharacteristics</c>), keyed WS…FP.</param>
    /// <param name="bonuses">The held talents' Starting Profile bonuses (<see cref="StartingProfile.BonusesFor"/>).</param>
    /// <param name="talentNames">Display names of those talents, for the Starting note.</param>
    /// <param name="advances">Total advance above Starting, per key.</param>
    /// <param name="ceilings">The current career's ceilings, or a creature career's package, per key.</param>
    public static IReadOnlyList<ProfileRowDto> Rows(
        IReadOnlyDictionary<string, int?> rolled,
        IReadOnlyList<(string TalentSlug, ProfileBonus Bonus)> bonuses,
        IReadOnlyDictionary<string, string> talentNames,
        IReadOnlyDictionary<string, int> advances,
        IReadOnlyDictionary<string, int> ceilings)
    {
        var starting = new Dictionary<string, int?>(StartingProfile.Apply(rolled, bonuses.Select(b => b.Bonus)));
        var current = starting.ToDictionary(
            p => p.Key, p => p.Value is int v ? Characteristics.CurrentCharacteristic(v, advances.GetValueOrDefault(p.Key)) : (int?)null);
        starting["SB"] = starting.GetValueOrDefault("S") is int ss ? Characteristics.StrengthBonus(ss) : null;
        starting["TB"] = starting.GetValueOrDefault("T") is int st ? Characteristics.ToughnessBonus(st) : null;
        current["SB"] = current.GetValueOrDefault("S") is int cs ? Characteristics.StrengthBonus(cs) : null;
        current["TB"] = current.GetValueOrDefault("T") is int ct ? Characteristics.ToughnessBonus(ct) : null;

        string? Note(string key)
        {
            var parts = bonuses.Where(b => b.Bonus.Characteristic == key)
                .Select(b => $"{talentNames.GetValueOrDefault(b.TalentSlug, b.TalentSlug)} +{b.Bonus.Bonus}{(MainKeys.Contains(key) ? "%" : "")}")
                .ToList();
            return parts.Count == 0 ? null : "Includes " + string.Join(", ", parts);
        }

        return [.. Keys.Select(k => new ProfileRowDto(
            k, starting.GetValueOrDefault(k), Note(k),
            NeverBought.Contains(k) ? null : ceilings.GetValueOrDefault(k),
            NeverBought.Contains(k) ? null : advances.GetValueOrDefault(k),
            current.GetValueOrDefault(k)))];
    }
}
