using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Endpoints.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Derived;

namespace WFRP.Api.Characters;

/// <summary>The rules rows a saved document points at, by slug. A slug absent from a dictionary no
/// longer resolves (a row retired after a redeploy) -- the caller decides how to degrade.
/// <c>Entry</c> is the bestiary entry a v3 NPC's <c>statBlockSlug</c> names (null when there is none
/// or it no longer resolves); <c>EntrySpecialRules</c> are its special rules' rows, for their test bonuses.</summary>
public sealed record ResolvedRules(
    IReadOnlyDictionary<string, Skill> Skills,
    IReadOnlyDictionary<string, Talent> Talents,
    IReadOnlyDictionary<string, Weapon> Weapons,
    IReadOnlyDictionary<string, Armour> Armour,
    IReadOnlyDictionary<string, Trapping> Trappings,
    IReadOnlyDictionary<string, Spell> Spells,
    IReadOnlyDictionary<string, Insanity> Insanities,
    IReadOnlyDictionary<string, PermanentInjury> Injuries,
    IReadOnlyDictionary<string, SkillDef> SkillCatalog,
    StatBlockDetailDto? Entry,
    IReadOnlyList<SpecialRule> EntrySpecialRules,
    IReadOnlyDictionary<string, string> CareerNames);

/// <summary>
/// AD-10: the ONE place a saved character's rules rows are read for display. A saved character
/// resolves its content regardless of the caller's current book selection (§2.6), so every query
/// here ignores the book filter -- centralised beside <see cref="CharacterReferenceValidator"/>
/// (the write-side precedent) so no character handler ever touches <c>IgnoreQueryFilters()</c>
/// itself. Rows carry their <c>SourceBook</c> so the caller can flag a disabled book inline
/// instead of silently dropping the entry.
/// </summary>
public static class SavedCharacterResolver
{
    public static async Task<ResolvedRules> ResolveAsync(RulesDbContext db, JsonObject document, CancellationToken ct = default)
    {
        var equipment = document["equipment"] as JsonObject;

        var skills = Slugs(document, "skills", "skillSlug");
        var talents = Slugs(document, "talents", "talentSlug");
        var weapons = Slugs(equipment, "weapons", "weaponSlug");
        var armour = Slugs(equipment, "armour", "armourSlug");
        var trappings = Slugs(equipment, "trappings", "trappingSlug");
        var spells = Slugs(document, "spells", "spellSlug");
        var insanities = Slugs(document, "insanities", "insanitySlug");
        var injuries = Slugs(document, "injuries", "injurySlug");
        var entry = document["statBlockSlug"] is JsonValue v && v.TryGetValue<string>(out var statBlockSlug)
            ? await StatBlockDetails.LoadIgnoringFilterAsync(db, statBlockSlug, ct)
            : null;
        var entryRules = entry is null ? [] : entry.SpecialRules.Select(r => r.Slug).ToList();

        return new ResolvedRules(
            await Load(skills, s => db.Skills.IgnoreQueryFilters().Include(x => x.SourceBook).Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await Load(talents, s => db.Talents.IgnoreQueryFilters().Include(x => x.SourceBook)
                .Include(x => x.TestBonuses).ThenInclude(b => b.Skill)
                .Include(x => x.ProfileBonuses)
                .Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await Load(weapons, s => db.Weapons.IgnoreQueryFilters().Include(x => x.SourceBook)
                .Include(x => x.QualityLinks).ThenInclude(l => l.Quality).ThenInclude(q => q.SourceBook)
                .Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await Load(armour, s => db.Armour.IgnoreQueryFilters().Include(x => x.SourceBook).Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await Load(trappings, s => db.Trappings.IgnoreQueryFilters().Include(x => x.SourceBook).Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await Load(spells, s => db.Spells.IgnoreQueryFilters().Include(x => x.SourceBook).Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await Load(insanities, s => db.Insanities.IgnoreQueryFilters().Include(x => x.SourceBook).Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await Load(injuries, s => db.PermanentInjuries.IgnoreQueryFilters().Include(x => x.SourceBook).Where(x => s.Contains(x.Slug)), x => x.Slug, ct),
            await TestTotalsInput.CatalogAsync(db, ct),
            entry,
            [.. (await Load(entryRules, s => db.SpecialRules.IgnoreQueryFilters()
                .Include(x => x.TestBonuses).ThenInclude(b => b.Skill)
                .Where(x => s.Contains(x.Slug)), x => x.Slug, ct)).Values],
            await CareerHistoryNamesAsync(db, Slugs(document, "careerHistory", "careerSlug"), ct));
    }

    /// <summary>The career line's names: careers and creature careers in one query, book filter ignored.</summary>
    private static async Task<IReadOnlyDictionary<string, string>> CareerHistoryNamesAsync(RulesDbContext db, List<string> slugs, CancellationToken ct) =>
        slugs.Count == 0 ? new Dictionary<string, string>() : (await db.Careers.IgnoreQueryFilters().Where(c => slugs.Contains(c.Slug))
                .Select(c => new { c.Slug, c.Name })
                .Concat(db.CreatureCareers.IgnoreQueryFilters().Where(c => slugs.Contains(c.Slug)).Select(c => new { c.Slug, c.Name }))
                .ToListAsync(ct))
            .DistinctBy(n => n.Slug).ToDictionary(n => n.Slug, n => n.Name);

    /// <summary>The Starting Profile bonuses of a saved character's talents (2026-11-17), book filter
    /// ignored like every saved-character read -- for the paths that need the current profile without
    /// the whole <see cref="ResolvedRules"/>.</summary>
    public static async Task<IReadOnlyDictionary<string, IReadOnlyList<ProfileBonus>>> ProfileBonusesAsync(
        RulesDbContext db, IEnumerable<string> talentSlugs, CancellationToken ct = default) =>
        CharacterProfile.Catalog((await Load([.. talentSlugs.Distinct()], s => db.Talents.IgnoreQueryFilters()
            .Include(x => x.ProfileBonuses).Where(x => s.Contains(x.Slug)), x => x.Slug, ct)).Values);

    /// <summary>Display names for career slugs (careers, then creature careers), book filter ignored --
    /// the saved-library list's career column. A slug that no longer resolves is absent.</summary>
    public static async Task<Dictionary<string, string>> CareerNamesAsync(RulesDbContext db, List<string> slugs, CancellationToken ct = default)
    {
        var names = await db.Careers.IgnoreQueryFilters().Where(c => slugs.Contains(c.Slug))
            .Select(c => new { c.Slug, c.Name }).ToDictionaryAsync(c => c.Slug, c => c.Name, ct);
        var creatureSlugs = slugs.Where(s => !names.ContainsKey(s)).ToList();
        if (creatureSlugs.Count > 0)
        {
            foreach (var c in await db.CreatureCareers.IgnoreQueryFilters().Where(c => creatureSlugs.Contains(c.Slug))
                         .Select(c => new { c.Slug, c.Name }).ToListAsync(ct))
            {
                names[c.Slug] = c.Name;
            }
        }

        return names;
    }

    private static async Task<Dictionary<string, T>> Load<T>(
        List<string> slugs, Func<List<string>, IQueryable<T>> query, Func<T, string> slugOf, CancellationToken ct)
    {
        if (slugs.Count == 0)
        {
            return [];
        }

        return (await query(slugs).ToListAsync(ct)).ToDictionary(slugOf, StringComparer.Ordinal);
    }

    private static List<string> Slugs(JsonObject? container, string array, string property) =>
        container?[array] is JsonArray items
            ? [.. items.OfType<JsonObject>().Select(i => i[property]?.GetValue<string>()).OfType<string>().Distinct()]
            : [];
}
