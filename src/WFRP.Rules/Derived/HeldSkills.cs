namespace WFRP.Rules.Derived;

public static class HeldSkills
{
    /// <summary>Adds <paramref name="added"/> to <paramref name="held"/>: a skill already held (same slug,
    /// specialisation equal ignoring case) is taken again, +10 mastery up to +20; any other is appended.</summary>
    public static IReadOnlyList<HeldSkill> Merge(IReadOnlyList<HeldSkill> held, IReadOnlyList<HeldSkill> added)
    {
        var merged = held.ToList();
        foreach (var skill in added)
        {
            var i = merged.FindIndex(h => h.Slug == skill.Slug
                && string.Equals(h.Specialisation, skill.Specialisation, StringComparison.OrdinalIgnoreCase));
            if (i < 0)
            {
                merged.Add(skill);
            }
            else
            {
                merged[i] = merged[i] with { Mastery = Math.Min(merged[i].Mastery + 10, 20) };
            }
        }

        return merged;
    }
}
