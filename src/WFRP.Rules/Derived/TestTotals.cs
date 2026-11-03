namespace WFRP.Rules.Derived;

/// <summary>One authored bonus: aimed at a skill (optionally only some specialisations) or at a
/// characteristic. <c>Condition</c> null means always on.</summary>
public sealed record TestBonus(string? SkillSlug, IReadOnlyList<string>? Specialisations, string? Characteristic, int Bonus, string? Condition);

/// <summary>A talent or special rule and the bonuses it grants.</summary>
public sealed record BonusSource(string Slug, IReadOnlyList<TestBonus> Bonuses);

public sealed record SkillDef(string Slug, string Name, string Characteristic, bool IsBasic);

public sealed record HeldSkill(string Slug, string? Specialisation, int Mastery);

/// <summary>A held skill's combined bonus (mastery + always-on bonuses) and its total, null when
/// the characteristic is absent.</summary>
public sealed record SkillTotal(int Bonus, int? Total);

/// <summary>A result shown in the granting entry. <c>Skill</c> is the display name
/// ("Speak Language (Reikspiel)"), null on a characteristic line. <c>Halved</c>: an untrained basic
/// skill, tested at half the characteristic.</summary>
public sealed record TestLine(string? Skill, string Characteristic, bool Halved, int Bonus, int Total, string? Condition);

public sealed record TestTotalsResult(IReadOnlyList<SkillTotal> Skills, IReadOnlyDictionary<string, IReadOnlyList<TestLine>> Lines);

/// <summary>
/// Skill totals with talent and special-rule bonuses (docs/superpowers/specs/2026-11-03-skill-totals-design.md).
/// Always-on skill bonuses fold into the held skill. Everything else -- a conditional bonus, or an
/// always-on bonus for a skill not held -- becomes a line in the granting source's entry, never a
/// change to the skill's own total.
/// </summary>
public static class TestTotals
{
    public static TestTotalsResult Compute(
        IReadOnlyDictionary<string, int?> characteristics, IReadOnlyList<HeldSkill> skills,
        IReadOnlyList<BonusSource> sources, IReadOnlyDictionary<string, SkillDef> catalog)
    {
        var distinct = sources.DistinctBy(s => s.Slug).ToList();
        int? ValueOf(string key) => characteristics.TryGetValue(key, out var v) ? v : null;

        var bonuses = skills.Select(s => s.Mastery + distinct
            .SelectMany(src => src.Bonuses)
            .Where(b => b.Condition is null && Matches(b, s))
            .Sum(b => b.Bonus)).ToList();

        var totals = skills.Select((s, i) =>
        {
            var value = catalog.TryGetValue(s.Slug, out var def) ? ValueOf(def.Characteristic) : null;
            return new SkillTotal(bonuses[i], value + bonuses[i]);
        }).ToList();

        var lines = new Dictionary<string, IReadOnlyList<TestLine>>();
        foreach (var source in distinct)
        {
            var sourceLines = source.Bonuses.SelectMany(b => LinesFor(b)).ToList();
            if (sourceLines.Count > 0)
            {
                lines[source.Slug] = sourceLines;
            }
        }

        return new TestTotalsResult(totals, lines);

        IEnumerable<TestLine> LinesFor(TestBonus b)
        {
            if (b.Characteristic is { } key)
            {
                if (ValueOf(key) is int value)
                {
                    yield return new TestLine(null, key, false, b.Bonus, value + b.Bonus, b.Condition);
                }

                yield break;
            }

            var held = skills.Select((s, i) => (s, i)).Where(x => Matches(b, x.s)).ToList();
            if (held.Count > 0)
            {
                if (b.Condition is null)
                {
                    yield break; // already folded into the skill
                }

                foreach (var (s, i) in held)
                {
                    if (totals[i].Total is int total)
                    {
                        yield return new TestLine(DisplayName(s), catalog[s.Slug].Characteristic, false, bonuses[i] + b.Bonus, total + b.Bonus, b.Condition);
                    }
                }

                yield break;
            }

            if (b.SkillSlug is { } slug && catalog.TryGetValue(slug, out var def) && def.IsBasic && ValueOf(def.Characteristic) is int baseValue)
            {
                var halved = (int)Math.Ceiling(baseValue / 2.0); // SkillTest's untrained-basic rule
                yield return new TestLine(def.Name, def.Characteristic, true, b.Bonus, halved + b.Bonus, b.Condition);
            }
        }

        string DisplayName(HeldSkill s) =>
            s.Specialisation is null ? catalog[s.Slug].Name : $"{catalog[s.Slug].Name} ({s.Specialisation})";
    }

    private static bool Matches(TestBonus b, HeldSkill s) =>
        b.SkillSlug == s.Slug
        && (b.Specialisations is null
            || (s.Specialisation is not null && b.Specialisations.Contains(s.Specialisation, StringComparer.OrdinalIgnoreCase)));
}
