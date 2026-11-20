using System.Text.RegularExpressions;

namespace WFRP.Rules.Advancement;

/// <summary>A skill as a career offers it or a character holds it: the slug plus its
/// specialisation. Specialisations compare case-insensitively (`Trade (Apothecary)` =
/// `trade` + "apothecary"). A career option whose spec reads "any one|two|three|four" is a
/// wildcard: any specialisation of that skill, <see cref="WildcardCount"/> of them.</summary>
public sealed partial record SkillRef(string Slug, string? Spec)
{
    public int WildcardCount => Spec is null ? 0 : WildcardPattern().Match(Spec) is { Success: true } m
        ? m.Groups[1].Value.ToLowerInvariant() switch { "one" => 1, "two" => 2, "three" => 3, _ => 4 }
        : 0;

    public bool Equals(SkillRef? other) =>
        other is not null && string.Equals(Slug, other.Slug, StringComparison.Ordinal)
        && string.Equals(Spec, other.Spec, StringComparison.OrdinalIgnoreCase);

    public override int GetHashCode() =>
        HashCode.Combine(Slug, Spec is null ? 0 : StringComparer.OrdinalIgnoreCase.GetHashCode(Spec));

    public override string ToString() => Spec is null ? Slug : $"{Slug} ({Spec})";

    [GeneratedRegex("^any (one|two|three|four)$", RegexOptions.IgnoreCase)]
    private static partial Regex WildcardPattern();
}

/// <summary>A skill the character knows, with its mastery (0, 10 or 20).</summary>
public sealed record KnownSkill(SkillRef Skill, int Mastery);

/// <summary>One of a career's skill entries: its options are alternatives -- pick one.</summary>
public sealed record SkillGroup(int GroupIndex, IReadOnlyList<SkillRef> Options);

/// <summary>One of a career's talent entries: its options are alternatives -- pick one.</summary>
public sealed record TalentGroup(int GroupIndex, IReadOnlyList<string> Options);

/// <summary>What a logged purchase bought (saved character v4's `careerHistory[].purchases[].kind`).</summary>
public enum PurchaseKind { Characteristic, Skill, Mastery, Talent, SpecialTrainingSkill, SpecialTrainingTalent }

/// <summary>One XP spend, recorded against the career it was made in -- enough to undo it exactly.
/// <paramref name="Target"/> is the <see cref="AdvanceKey"/> name, skill slug or talent slug.</summary>
public sealed record LoggedPurchase(PurchaseKind Kind, string Target, string? Spec, int Xp);

/// <summary>The already-resolved facts about the character the engine judges a purchase against.
/// <paramref name="ArcaneLoreSkills"/> are the lore skills of the Arcane Lores the character knows
/// (`Sources/Magic.md` "Arcane Lores"): buyable at any time as if the current career offered them.</summary>
public sealed record CharacterFacts(
    string Race,
    bool IsNpc,
    bool IsVampire,
    bool HasInsanity,
    IReadOnlyList<KnownSkill> Skills,
    IReadOnlySet<string> Talents,
    IReadOnlySet<SkillRef> ArcaneLoreSkills)
{
    public KnownSkill? Known(SkillRef skill) => Skills.FirstOrDefault(s => s.Skill.Equals(skill));
}

/// <summary>Group satisfaction and option matching, shared by legality and the progress projection.</summary>
public static class Groups
{
    /// <summary>Holds any option; a wildcard option needs <see cref="SkillRef.WildcardCount"/> rows of its skill.</summary>
    public static bool Satisfied(SkillGroup group, IReadOnlyList<KnownSkill> skills) =>
        group.Options.Any(o => o.WildcardCount > 0
            ? skills.Count(s => s.Skill.Slug == o.Slug) >= o.WildcardCount
            : skills.Any(s => s.Skill.Equals(o)));

    public static bool Satisfied(TalentGroup group, IReadOnlySet<string> talents) =>
        group.Options.Any(talents.Contains);

    /// <summary>The option offers <paramref name="wanted"/>: equal, or a wildcard of the same skill with a spec given.</summary>
    public static bool Matches(SkillRef option, SkillRef wanted) =>
        option.Equals(wanted)
        || (option.WildcardCount > 0 && option.Slug == wanted.Slug && !string.IsNullOrWhiteSpace(wanted.Spec));
}
