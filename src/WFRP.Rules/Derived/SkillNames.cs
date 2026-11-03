namespace WFRP.Rules.Derived;

public static class SkillNames
{
    /// <summary>"Name" or "Name: Specialisation" (specialisation's first letter upper-cased, rest unchanged).</summary>
    public static string SkillName(string name, string? specialisation) =>
        string.IsNullOrEmpty(specialisation)
            ? name
            : $"{name}: {char.ToUpperInvariant(specialisation[0])}{specialisation[1..]}";
}
