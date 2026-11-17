using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;

namespace WFRP.Api.Endpoints.Npcs;

/// <summary>A creature career's rows projected into the NPC draft's shapes (data-model.md §1.6):
/// flat advances, and choice-group specs the shared resolver in <see cref="NpcGenerationEndpoints"/>
/// resolves exactly like an ordinary career's.</summary>
internal static class CreatureCareerProjection
{
    /// <summary>A text-only trapping option ("Flail") has no Trapping row; its option slug carries
    /// this prefix so the save path can tell it from a real trapping slug.</summary>
    public const string TextTrappingPrefix = "text:";

    /// <summary>The career's flat +X advances keyed by <c>AdvanceKey</c> name, or null if
    /// <paramref name="slug"/> is not a creature career.</summary>
    public static async Task<IReadOnlyDictionary<string, int>?> AdvancesAsync(
        RulesDbContext db, string slug, CancellationToken ct)
    {
        var career = await db.CreatureCareers.Include(c => c.Advances).FirstOrDefaultAsync(c => c.Slug == slug, ct);
        return career?.Advances.ToDictionary(a => a.Stat, a => a.Value);
    }

    public static async Task<List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>?> ChoiceSpecsAsync(
        RulesDbContext db, string slug, CancellationToken ct)
    {
        var career = await db.CreatureCareers
            .Include(c => c.SkillOptions).ThenInclude(o => o.Skill)
            .Include(c => c.TalentOptions).ThenInclude(o => o.Talent)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Trapping)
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
            db, career.TalentOptions.Select(o => (o.GroupIndex, o.Talent, o.WildcardFamily, o.WildcardCount)), ct));

        specs.AddRange(career.TrappingOptions.GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "trapping", GroupIndex: g.Key,
            // ponytail: interim (plan 2026-11-17-career-data Task 2) -- one linked trapping row keeps its
            // slug as before; everything else stays text. Task 3 offers every option with its items.
            Options: g.Select(o => o.Items is [{ Trapping: { } t }]
                ? new NpcChoiceGroupOptionDto(t.Slug, t.Name)
                : new NpcChoiceGroupOptionDto(TextTrappingPrefix + o.Text, o.Text)).ToList())));

        return specs;
    }
}
