using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Rules.Derived;

namespace WFRP.Api.Filtering;

/// <summary>
/// Maps rules rows into <see cref="TestTotals.Compute"/>'s plain inputs, and its lines back out as
/// DTOs -- assembled here, never calculated here (AD-13). Shared by every path that returns skill
/// values: stat blocks, saved characters and drafts.
/// </summary>
public static class TestTotalsInput
{
    public static BonusSource FromTalent(Talent t) => new(t.Slug, [.. t.TestBonuses.Select(ToBonus)]);

    public static BonusSource FromSpecialRule(SpecialRule r) => new(r.Slug, [.. r.TestBonuses.Select(ToBonus)]);

    /// <summary>Every skill, whatever the book selection: a bonus may name a skill the creature lacks.</summary>
    public static async Task<IReadOnlyDictionary<string, SkillDef>> CatalogAsync(RulesDbContext db, CancellationToken ct) =>
        (await db.Skills.IgnoreQueryFilters().AsNoTracking()
            .Select(s => new { s.Slug, s.Name, s.Characteristic, s.Type })
            .ToListAsync(ct))
        .ToDictionary(s => s.Slug, s => new SkillDef(s.Slug, s.Name, s.Characteristic, s.Type == "Basic"));

    public static IReadOnlyDictionary<string, int?> Characteristics(CharacteristicsDto c) => new Dictionary<string, int?>
    {
        ["WS"] = c.WS, ["BS"] = c.BS, ["S"] = c.S, ["T"] = c.T, ["Ag"] = c.Ag, ["Int"] = c.Int, ["WP"] = c.WP, ["Fel"] = c.Fel,
    };

    public static IReadOnlyList<TestLineDto> LinesFor(TestTotalsResult result, string sourceSlug) =>
        result.Lines.TryGetValue(sourceSlug, out var lines)
            ? [.. lines.Select(l => new TestLineDto(l.Skill, l.Characteristic, l.Halved, l.Bonus, l.Total, l.Condition))]
            : [];

    private static WFRP.Rules.Derived.TestBonus ToBonus(Data.Rules.Entities.TestBonus b) => new(
        b.Skill?.Slug,
        b.Specialisations is null ? null : JsonSerializer.Deserialize<string[]>(b.Specialisations),
        b.Characteristic, b.Bonus, b.Condition);
}
