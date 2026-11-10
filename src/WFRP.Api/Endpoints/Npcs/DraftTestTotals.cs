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
    IReadOnlyDictionary<string, IReadOnlyList<TestLineDto>> TalentLines,
    IReadOnlyList<NpcSkillDto> EntrySkills,
    IReadOnlyDictionary<string, IReadOnlyList<TestLineDto>> SpecialRuleLines);

/// <summary>
/// One pass per Character/NPC draft response (docs/superpowers/specs/2026-11-03-skill-totals-design.md):
/// held skills are the racial skills plus each resolved skill group's pick (mastery 0); bonus
/// sources are the random and racial talents plus each resolved talent group's pick. An unresolved
/// group grants nothing. A bestiary entry's skills are held too, and a chosen career skill the entry
/// already has is merged into it (<see cref="HeldSkills.Merge"/>); its talents and special rules are
/// bonus sources. Assembled here, never calculated here (AD-13).
/// </summary>
internal static class DraftTestTotals
{
    public static async Task<DraftTotals> ComputeAsync(
        RulesDbContext db, NpcCharacteristicsDto c, IReadOnlyList<string> randomTalents,
        IReadOnlyList<NpcSkillDto> racialSkills, IReadOnlyList<NpcTalentDto> racialTalents,
        IReadOnlyList<NpcChoiceGroupDto> groups,
        IReadOnlyList<NpcSkillDto> entrySkills, IReadOnlyList<NpcTalentDto> entryTalents,
        IReadOnlyList<string> entrySpecialRules, CancellationToken ct)
    {
        var chosenSkills = groups
            .Where(g => g.Kind == "skill" && g.ChosenSlug is not null)
            .Select(g => (Group: g, Option: g.Options.FirstOrDefault(o => o.Key == g.ChosenSlug)))
            .ToList();
        var owned = HeldSkills.Merge(
            [.. entrySkills.Select(s => new HeldSkill(s.SkillSlug, s.Specialisation, s.Mastery))],
            [.. chosenSkills.Select(x => new HeldSkill(x.Option?.Slug ?? x.Group.ChosenSlug!, x.Option?.Specialisation, 0))]).ToList();
        var held = racialSkills.Select(s => new HeldSkill(s.SkillSlug, s.Specialisation, s.Mastery)).Concat(owned).ToList();

        var talentSlugs = randomTalents
            .Concat(racialTalents.Select(t => t.TalentSlug))
            .Concat(entryTalents.Select(t => t.TalentSlug))
            .Concat(groups.Where(g => g.Kind == "talent" && g.ChosenSlug is not null).Select(g => g.ChosenSlug!))
            .Distinct()
            .ToList();
        var talents = await db.Talents.IgnoreQueryFilters().AsNoTracking()
            .Include(t => t.TestBonuses).ThenInclude(b => b.Skill)
            .Where(t => talentSlugs.Contains(t.Slug))
            .ToListAsync(ct);
        var specialRules = await db.SpecialRules.IgnoreQueryFilters().AsNoTracking()
            .Include(r => r.TestBonuses).ThenInclude(b => b.Skill)
            .Where(r => entrySpecialRules.Contains(r.Slug))
            .ToListAsync(ct);

        var totals = TestTotals.Compute(
            TestTotalsInput.Characteristics(new CharacteristicsDto(
                c.WS, c.BS, c.S, c.T, c.Ag, c.Int, c.WP, c.Fel, c.A, c.W, c.SB, c.TB, c.M, c.Mag, c.IP, c.FP)),
            held,
            [.. talents.Select(TestTotalsInput.FromTalent), .. specialRules.Select(TestTotalsInput.FromSpecialRule)],
            await TestTotalsInput.CatalogAsync(db, ct));

        var skills = racialSkills.Select((s, i) => s with { Bonus = totals.Skills[i].Bonus, EffectiveValue = totals.Skills[i].Total }).ToList();
        var ownedTotals = totals.Skills.Skip(racialSkills.Count).ToList();
        var entry = entrySkills.Select((s, i) => s with
        {
            Mastery = owned[i].Mastery, Bonus = ownedTotals[i].Bonus, EffectiveValue = ownedTotals[i].Total,
        }).ToList();
        // A chosen skill reports the total of the held skill it became: its own, or the entry's it merged into.
        var chosenTotals = chosenSkills
            .Select(x => (x.Group, Total: ownedTotals[owned.FindIndex(h => h.Slug == (x.Option?.Slug ?? x.Group.ChosenSlug)
                && string.Equals(h.Specialisation, x.Option?.Specialisation, StringComparison.OrdinalIgnoreCase))]))
            .ToDictionary(x => x.Group, x => x.Total);
        var resolvedGroups = groups
            .Select(g => chosenTotals.TryGetValue(g, out var t) ? g with { ChosenBonus = t.Bonus, ChosenEffectiveValue = t.Total } : g)
            .ToList();
        var lines = talentSlugs
            .Select(slug => (slug, Lines: TestTotalsInput.LinesFor(totals, slug)))
            .Where(x => x.Lines.Count > 0)
            .ToDictionary(x => x.slug, x => x.Lines);

        var ruleLines = specialRules.ToDictionary(r => r.Slug, r => TestTotalsInput.LinesFor(totals, r.Slug));

        return new DraftTotals(skills, resolvedGroups, lines, entry, ruleLines);
    }
}
