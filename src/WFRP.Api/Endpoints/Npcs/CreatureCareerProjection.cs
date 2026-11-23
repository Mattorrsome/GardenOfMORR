using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Npcs;

/// <summary>A creature career's rows projected into the NPC draft's shapes (data-model.md §1.6):
/// flat advances, and choice-group specs the shared resolver in <see cref="NpcGenerationEndpoints"/>
/// resolves exactly like an ordinary career's.</summary>
internal static class CreatureCareerProjection
{
    /// <summary>Every career trapping option's slug is its printed text behind this prefix
    /// (2026-11-17): an option may link several rows or none, so the text is its identity.</summary>
    public const string TextTrappingPrefix = "text:";

    /// <summary>One career (or creature career) trapping option as a choice-group option: keyed and
    /// labelled by its printed text, carrying the rows it links and the text they leave over, which
    /// the client writes into the character's equipment and text trappings.</summary>
    public static NpcChoiceGroupOptionDto TrappingOption(string text, IEnumerable<ITrappingLink> items, string? remainder, int? quantity) =>
        new(TextTrappingPrefix + text, text, Items: RulesEnrichment.ToItems(items), Remainder: remainder, Quantity: quantity);

    /// <summary>The career's flat +X advances keyed by <c>AdvanceKey</c> name, or null if
    /// <paramref name="slug"/> is not a creature career.</summary>
    public static async Task<IReadOnlyDictionary<string, int>?> AdvancesAsync(
        RulesDbContext db, string slug, CancellationToken ct)
    {
        var career = await db.CreatureCareers.Include(c => c.Advances).FirstOrDefaultAsync(c => c.Slug == slug, ct);
        return career?.Advances.ToDictionary(a => a.Stat, a => a.Value);
    }

    public static async Task<List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>?> ChoiceSpecsAsync(
        RulesDbContext db, string slug, CancellationToken ct, bool ignoreBookFilter = false)
    {
        var career = await (ignoreBookFilter ? db.CreatureCareers.IgnoreQueryFilters() : db.CreatureCareers)
            .Include(c => c.SkillOptions).ThenInclude(o => o.Skill)
            .Include(c => c.TalentOptions).ThenInclude(o => o.Talent)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Trapping)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Weapon)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Armour)
            .FirstOrDefaultAsync(c => c.Slug == slug, ct);
        if (career is null)
        {
            return null;
        }

        var specs = new List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>();

        specs.AddRange(career.SkillOptions.GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "skill", GroupIndex: g.Key,
            Options: g.Select(o => new NpcChoiceGroupOptionDto(
                o.Skill.Slug, o.Specialisation is null ? o.Skill.Name : $"{o.Skill.Name} ({o.Specialisation})",
                o.Skill.Characteristic, o.Specialisation)).ToList())));

        specs.AddRange(await NpcGenerationEndpoints.TalentSpecsAsync(
            db, career.TalentOptions.Select(o => (o.GroupIndex, o.Talent, o.WildcardFamily, o.WildcardCount)), ct, ignoreBookFilter));

        specs.AddRange(career.TrappingOptions.GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "trapping", GroupIndex: g.Key,
            Options: g.Select(o => TrappingOption(o.Text, o.Items, o.Remainder, o.Quantity)).ToList())));

        return specs;
    }
}
