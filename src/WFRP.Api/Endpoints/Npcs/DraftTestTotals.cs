using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Derived;

namespace WFRP.Api.Endpoints.Npcs;

/// <summary>The draft's skill totals and talent lines, from <see cref="TestTotals.Compute"/>.</summary>
public sealed record DraftTotals(
    IReadOnlyList<NpcSkillDto> RacialSkills,
    IReadOnlyList<NpcChoiceGroupDto> CareerChoiceGroups,
    IReadOnlyDictionary<string, IReadOnlyList<TestLineDto>> TalentLines);

/// <summary>
/// One pass per Character/NPC draft response (docs/superpowers/specs/2026-11-03-skill-totals-design.md):
/// held skills are the racial skills plus each resolved skill group's pick (mastery 0); bonus
/// sources are the random and racial talents plus each resolved talent group's pick. An unresolved
/// group grants nothing. Assembled here, never calculated here (AD-13).
/// </summary>
internal static class DraftTestTotals
{
    public static async Task<DraftTotals> ComputeAsync(
        RulesDbContext db, NpcCharacteristicsDto c, IReadOnlyList<string> randomTalents,
        IReadOnlyList<NpcSkillDto> racialSkills, IReadOnlyList<NpcTalentDto> racialTalents,
        IReadOnlyList<NpcChoiceGroupDto> groups, CancellationToken ct)
    {
        var chosenSkills = groups
            .Where(g => g.Kind == "skill" && g.ChosenSlug is not null)
            .Select(g => (Group: g, Option: g.Options.FirstOrDefault(o => o.Slug == g.ChosenSlug)))
            .ToList();
        var held = racialSkills.Select(s => new HeldSkill(s.SkillSlug, s.Specialisation, s.Mastery))
            .Concat(chosenSkills.Select(x => new HeldSkill(x.Group.ChosenSlug!, x.Option?.Specialisation, 0)))
            .ToList();

        var talentSlugs = randomTalents
            .Concat(racialTalents.Select(t => t.TalentSlug))
            .Concat(groups.Where(g => g.Kind == "talent" && g.ChosenSlug is not null).Select(g => g.ChosenSlug!))
            .Distinct()
            .ToList();
        var talents = await db.Talents.IgnoreQueryFilters().AsNoTracking()
            .Include(t => t.TestBonuses).ThenInclude(b => b.Skill)
            .Where(t => talentSlugs.Contains(t.Slug))
            .ToListAsync(ct);

        var totals = TestTotals.Compute(
            TestTotalsInput.Characteristics(new CharacteristicsDto(
                c.WS, c.BS, c.S, c.T, c.Ag, c.Int, c.WP, c.Fel, c.A, c.W, c.SB, c.TB, c.M, c.Mag, c.IP, c.FP)),
            held,
            [.. talents.Select(TestTotalsInput.FromTalent)],
            await TestTotalsInput.CatalogAsync(db, ct));

        var skills = racialSkills.Select((s, i) => s with { Bonus = totals.Skills[i].Bonus, EffectiveValue = totals.Skills[i].Total }).ToList();
        var chosenTotals = chosenSkills
            .Select((x, i) => (x.Group, Total: totals.Skills[racialSkills.Count + i]))
            .ToDictionary(x => x.Group, x => x.Total);
        var resolvedGroups = groups
            .Select(g => chosenTotals.TryGetValue(g, out var t) ? g with { ChosenBonus = t.Bonus, ChosenEffectiveValue = t.Total } : g)
            .ToList();
        var lines = talentSlugs
            .Select(slug => (slug, Lines: TestTotalsInput.LinesFor(totals, slug)))
            .Where(x => x.Lines.Count > 0)
            .ToDictionary(x => x.slug, x => x.Lines);

        return new DraftTotals(skills, resolvedGroups, lines);
    }
}
