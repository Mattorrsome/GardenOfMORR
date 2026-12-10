namespace WFRP.Rules.Advancement;

/// <summary>The twelve characteristics an advance may target: the eight Main Profile
/// plus A, W, M, Mag from the Secondary. IP and FP are deliberately absent -- they are
/// never buyable with Experience Points (`rules-engine.md` §3c), so there is no enum
/// value a purchase could ever target for them (a compile-time impossibility, not a
/// runtime refusal).</summary>
public enum AdvanceKey
{
    WS, BS, S, T, Ag, Int, WP, Fel,
    A, W, M, Mag,
}

/// <summary>Helpers over <see cref="AdvanceKey"/>: which profile it belongs to, the xp-cost
/// step for it, and how its value is printed (`rules-engine.md` §3).</summary>
public static class AdvanceKeys
{
    private static readonly HashSet<AdvanceKey> MainProfileKeys =
    [
        AdvanceKey.WS, AdvanceKey.BS, AdvanceKey.S, AdvanceKey.T,
        AdvanceKey.Ag, AdvanceKey.Int, AdvanceKey.WP, AdvanceKey.Fel,
    ];

    public static bool IsMainProfile(AdvanceKey key) => MainProfileKeys.Contains(key);

    /// <summary>+5% for a Main Profile characteristic, +1 for Secondary.</summary>
    public static int StepFor(AdvanceKey key) => IsMainProfile(key) ? 5 : 1;

    /// <summary>Advance boxes ticked for <paramref name="advancePoints"/> of advance.</summary>
    public static int BoxesTaken(AdvanceKey key, int advancePoints) => advancePoints / StepFor(key);

    /// <summary>Prints e.g. "WS +10%" or "W +2" -- Main Profile advances carry a percent sign, Secondary do not.</summary>
    public static string Format(AdvanceKey key, int value) =>
        IsMainProfile(key) ? $"{key} +{value}%" : $"{key} +{value}";
}

/// <summary>Whether a career is Basic or Advanced -- governs the career-entry cost/refusal branch.</summary>
public enum CareerTier { Basic, Advanced }

/// <summary>A career's advance ceilings, per characteristic -- the maximum TOTAL advance above the
/// Starting Profile currently available, never a per-purchase allowance and never stacked across
/// careers held (`rules-engine.md` §3). Sparse: an absent key is the book's dash and permits nothing.</summary>
public sealed record CareerScheme(IReadOnlyDictionary<AdvanceKey, int> Ceilings)
{
    public int CeilingFor(AdvanceKey key) => Ceilings.GetValueOrDefault(key);
}

/// <summary>The caller-supplied, already-resolved projection of a Career (or creature career) row
/// that the engine needs to judge a purchase -- never the EF entity itself (AD-1). Its skill and
/// talent groups are the career's choice groups, indexed as the creation picks index them.
/// <paramref name="RaceRestriction"/> is the career's own entry limit (null: none). A creature
/// career (<paramref name="IsCreature"/>) is a fixed package applied on entry: nothing to buy in it.</summary>
public sealed record CareerSummary(
    string Slug,
    string Name,
    CareerTier Tier,
    IReadOnlySet<string> ExitSlugs,
    CareerScheme Scheme,
    IReadOnlyList<SkillGroup> SkillGroups,
    IReadOnlyList<TalentGroup> TalentGroups,
    IReadOnlySet<string>? RaceRestriction,
    bool RequiresInsanity,
    bool IsCreature,
    bool VampireOnly);
