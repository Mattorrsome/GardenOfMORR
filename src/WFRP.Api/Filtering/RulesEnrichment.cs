using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Rules.Derived;

namespace WFRP.Api.Filtering;

/// <summary>
/// Entity → DTO. **Enrichment is assembled here, never calculated here** (AD-13): every
/// game-meaningful value comes from <c>WFRP.Rules</c>. A skill's bonus and total, and a talent's or
/// special rule's result lines, are <c>WFRP.Rules.Derived.TestTotals.Compute</c> called with values
/// read off the rows. There is no arithmetic in this file.
/// </summary>
public static class RulesEnrichment
{
    public static BookDto ToDto(this SourceBook b) => new(b.Code, b.Title, b.Description);

    public static SkillDto ToDto(this Skill s) =>
        new(s.Slug, s.Name, s.Characteristic, s.Type, s.Description, s.IsGrouped, s.SourceBook.Code);

    public static TalentDto ToDto(this Talent t) =>
        new(t.Slug, t.Name, t.Description, t.MaxTimes, t.IsTrait, t.HasUnextractedRules, t.SourceBook.Code);

    public static WeaponQualityDto ToDto(this WeaponQuality q) =>
        new(q.Slug, q.Name, q.Description, q.SourceBook.Code);

    public static WeaponDto ToDto(this Weapon w) =>
        new(w.Slug, w.Name, w.Class, w.Cost, w.Encumbrance, w.GroupName, w.DamageFormula,
            w.Range, w.Reload, w.Availability, w.TwoHanded, w.Qualities(), w.SourceBook.Code, w.Natural);

    public static ArmourDto ToDto(this Armour a) =>
        new(a.Slug, a.Name, a.Type, a.Cost, a.Encumbrance, a.LocationsCovered,
            a.ArmourPoints, a.Availability, a.SourceBook.Code);

    public static TrappingDto ToDto(this Trapping t) =>
        new(t.Slug, t.Name, t.Category, t.Cost, t.Encumbrance, t.Availability, t.SourceBook.Code);

    public static LoreDto ToDto(this Lore l) =>
        new(l.Slug, l.Name, l.Type,
            l.LoreSkill is null ? null : new SkillRef(l.LoreSkill.Slug, l.LoreSkill.Name),
            l.LoreSkillSpecialisation, l.IsNpcOnly, l.SourceBook.Code);

    public static SpellDto ToDto(this Spell s) =>
        new(s.Slug, s.Name, s.Lore.Slug, s.CastingNumber, s.CastingTime, s.Range, s.Target,
            s.Duration, s.Ingredient, s.IngredientBonus, s.Description, s.SourceBook.Code);

    public static RandomTableDto ToDto(this RandomTable t) =>
        new(t.Code, t.Name, t.DieExpression, t.Successor?.Code, t.SourceBook.Code,
            [.. t.Entries
                .OrderBy(e => e.ColumnKey).ThenBy(e => e.RollMin)
                .Select(e => new RandomTableEntryDto(e.ColumnKey, e.RollMin, e.RollMax, e.Result, e.ResultRef))]);

    // ---- Careers ---------------------------------------------------------------------------

    public static CareerSummaryDto ToSummary(this Career c) =>
        new(c.Slug, c.Name, c.Type, c.Description, c.Note, Races(c.RaceRestriction),
            c.RequiresInsanity, c.SourceBook.Code);

    public static CareerDetailDto ToDetail(this Career c) =>
        new(c.Slug, c.Name, c.Type, c.Description, c.Note, Races(c.RaceRestriction), c.RequiresInsanity,
            c.SourceBook.Code,
            [.. c.Advances.Select(a => new CareerAdvanceDto(a.Stat, a.Value))],
            Grouped(c.SkillOptions, o => o.GroupIndex, o =>
                new CareerSkillOptionDto(o.Skill.Slug, o.Skill.Name, o.Skill.Characteristic,
                    o.Skill.Type, o.Skill.IsGrouped, o.Specialisation, o.Skill.Description)),
            Grouped(c.TalentOptions, o => o.GroupIndex, o =>
                new CareerTalentOptionDto(
                    o.Talent is null ? null : new TalentRef(o.Talent.Slug, o.Talent.Name, o.Talent.Description),
                    o.WildcardFamily, o.WildcardCount, o.ChooseN,
                    [.. o.From.Select(f => new TalentRef(f.Talent.Slug, f.Talent.Name, f.Talent.Description))])),
            Grouped(c.TrappingOptions, o => o.GroupIndex, o =>
                new CareerTrappingOptionDto(o.Text, ToItems(o.Items), o.Remainder, o.Quantity)),
            Links(c.Entries.Select(e => e.FromCareer)),
            Links(c.Exits.Select(e => e.ToCareer)));

    /// <summary>
    /// A trapping option's linked rows, either career family. A row the book filter hides has a
    /// null navigation and is left out (AD-10), as a filtered trapping always was.
    /// </summary>
    public static List<TrappingItemDto> ToItems(IEnumerable<ITrappingLink> items) =>
        [.. items.Select(i => (Link: i, Row: LinkedRow(i)))
                 .Where(x => x.Row is not null)
                 .Select(x => new TrappingItemDto(x.Link.Kind, x.Row!.Value.Slug, x.Row.Value.Name, x.Link.Quantity, x.Link.Craftsmanship))];

    private static (string Slug, string Name)? LinkedRow(ITrappingLink i) => i.Kind switch
    {
        "weapon" => i.Weapon is { } w ? (w.Slug, w.Name) : null,
        "armour" => i.Armour is { } a ? (a.Slug, a.Name) : null,
        _ => i.Trapping is { } t ? (t.Slug, t.Name) : null,
    };

    /// <summary>rules.sqlite stores the restriction as a JSON array of race slugs (build-rulesdb).</summary>
    private static string[]? Races(string? json) =>
        json is null ? null : System.Text.Json.JsonSerializer.Deserialize<string[]>(json);

    private static List<CareerLinkDto> Links(IEnumerable<Career> careers) =>
        [.. careers.OrderBy(c => c.Name, StringComparer.Ordinal).ThenBy(c => c.Slug, StringComparer.Ordinal)
                   .Select(c => new CareerLinkDto(c.Slug, c.Name))];

    private static List<ChoiceGroupDto<TDto>> Grouped<TRow, TDto>(
        IEnumerable<TRow> rows, Func<TRow, int> groupIndex, Func<TRow, TDto> project) =>
        [.. rows.GroupBy(groupIndex)
                .OrderBy(g => g.Key)
                .Select(g => new ChoiceGroupDto<TDto>(g.Key, [.. g.Select(project)]))];

    // ---- Stat blocks -----------------------------------------------------------------------

    public static StatBlockSummaryDto ToSummary(this StatBlock s, CareerRef? career) =>
        new(s.Slug, s.Name, s.Kind, s.Description, s.Faction,
            s.Race is null ? null : new RaceRef(s.Race.Slug, s.Race.Name), career,
            s.SlaughterMarginPrinted, s.SlaughterMarginComputed, s.HitLocationTableCode,
            s.SourceBook.Code);

    public static StatBlockDetailDto ToDetail(this StatBlock s, CareerRef? career, IReadOnlyDictionary<string, SkillDef> catalog)
    {
        var ch = s.Characteristics;
        var characteristics = new CharacteristicsDto(ch?.WS, ch?.BS, ch?.S, ch?.T, ch?.Ag, ch?.Int, ch?.WP, ch?.Fel,
            ch?.A, ch?.W, ch?.SB, ch?.TB, ch?.M, ch?.Mag, ch?.IP, ch?.FP);
        var skills = s.Skills.OrderBy(x => x.GroupIndex).ToList();
        var totals = TestTotals.Compute(
            TestTotalsInput.Characteristics(characteristics),
            [.. skills.Select(x => new HeldSkill(x.Skill.Slug, x.Specialisation, x.Mastery))],
            [.. s.Talents.Select(x => TestTotalsInput.FromTalent(x.Talent)),
             .. s.SpecialRules.Select(x => TestTotalsInput.FromSpecialRule(x.SpecialRule))],
            catalog);
        return new StatBlockDetailDto(
            s.Slug, s.Name, s.Kind, s.Description, s.Faction,
            s.Race is null ? null : new RaceRef(s.Race.Slug, s.Race.Name), career,
            s.SlaughterMarginPrinted, s.SlaughterMarginComputed, s.HitLocationTableCode,
            s.SourceBook.Code,
            characteristics,
            [.. skills.Select((x, i) => new StatBlockSkillDto(
                x.GroupIndex, x.Skill.Slug, x.Skill.Name, x.Specialisation, x.Skill.Characteristic,
                x.Mastery, totals.Skills[i].Total, x.Skill.Description, totals.Skills[i].Bonus))],
            [.. s.Talents.OrderBy(x => x.GroupIndex).Select(x => new StatBlockTalentDto(
                x.GroupIndex, x.Talent.Slug, x.Talent.Name, x.Talent.Description, x.Parameter,
                TestTotalsInput.LinesFor(totals, x.Talent.Slug)))],
            [.. s.Weapons.OrderBy(x => x.GroupIndex).Select(x => new StatBlockWeaponDto(
                x.GroupIndex, x.Weapon.Slug, x.Weapon.Name, x.Weapon.Class, x.DamageFormula ?? x.Weapon.DamageFormula,
                x.Weapon.Range, x.Weapon.Reload, x.Weapon.TwoHanded, x.Quantity, x.Note,
                x.Weapon.Qualities(),
                ch?.SB is int sbv ? Damage.EvaluateDamageFormula(x.DamageFormula ?? x.Weapon.DamageFormula, sbv) : null,
                x.Weapon.SpecialRule, DisplayName(x.Weapon.Name, x.Note)))],
            [.. s.Armour.Select(x => new StatBlockArmourDto(x.ArmourText, x.APHead, x.APArms, x.APBody, x.APLegs))],
            [.. s.Trappings.Select(x => new StatBlockTrappingDto(x.Text,
                x.Trapping is null ? null : new TrappingRef(x.Trapping.Slug, x.Trapping.Name), x.Quantity))],
            [.. s.SpecialRules.Select(x => new SpecialRuleDto(x.SpecialRule.Slug, x.SpecialRule.Name, x.SpecialRule.Text,
                TestTotalsInput.LinesFor(totals, x.SpecialRule.Slug), x.SpecialRule.TestBonuses.Count > 0))
                              .OrderBy(x => x.Slug, StringComparer.Ordinal)],
            // Printed talent order (link Id), and each lore's spells in printed order (Spell Id).
            [.. s.Lores.OrderBy(x => x.Id).Select(x => new StatBlockLoreDto(x.Lore.Slug, x.Lore.Name,
                [.. x.Lore.Spells.OrderBy(sp => sp.Id).Select(sp => sp.ToStatBlockSpell(x.Lore))]))],
            [.. s.Spells.OrderBy(x => x.Id).Select(x => x.Spell.ToStatBlockSpell(x.Spell.Lore))],
            WFRP.Api.Characters.CharacterStatBlockProjection.BestiaryIdentity(
                s.Race is null ? null : new RaceRef(s.Race.Slug, s.Race.Name), career));
    }

    private static StatBlockSpellDto ToStatBlockSpell(this Spell sp, Lore lore) =>
        new(sp.Slug, sp.Name, lore.Name, sp.CastingNumber, sp.CastingTime, sp.Range, sp.Target,
            sp.Duration, sp.Ingredient, sp.IngredientBonus, sp.Description);

    /// <summary>Presentation, not a rule value: a generic row's example list ("Hand Weapon (sword etc.)")
    /// never shows -- the note names the actual item ("Hand Weapon (Sword)"); without one it is plain "Hand Weapon".</summary>
    private static string DisplayName(string name, string? note) =>
        System.Text.RegularExpressions.Regex.Replace(name, @"\s*\([^)]*etc\.\)$", "")
        + (string.IsNullOrEmpty(note) ? "" : $" ({note})");

    private static List<WeaponQualityDto> Qualities(this Weapon w) =>
        [.. w.QualityLinks.Select(l => l.Quality.ToDto()).OrderBy(q => q.Slug, StringComparer.Ordinal)];
}
