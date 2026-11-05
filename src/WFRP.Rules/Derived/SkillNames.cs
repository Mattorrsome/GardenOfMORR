namespace WFRP.Rules.Derived;

public static class SkillNames
{
    /// <summary>"Name" or "Name: Specialisation" (specialisation's first letter upper-cased, rest unchanged).</summary>
    public static string SkillName(string name, string? specialisation) =>
        string.IsNullOrEmpty(specialisation)
            ? name
            : $"{name}: {char.ToUpperInvariant(specialisation[0])}{specialisation[1..]}";

    /// <summary>"Name" or "Name (Specialisation)": a test line's label is followed by a colon, so the
    /// specialisation goes in brackets instead.</summary>
    public static string TestLineName(string name, string? specialisation) =>
        string.IsNullOrEmpty(specialisation)
            ? name
            : $"{name} ({char.ToUpperInvariant(specialisation[0])}{specialisation[1..]})";
}
