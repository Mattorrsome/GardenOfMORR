using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints;
using WFRP.Api.Endpoints.Npcs;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Advancement;

namespace WFRP.Api.Characters;

/// <summary>
/// AD-11: every slug a character document carries is resolved against <c>RulesDbContext</c> at the
/// write boundary, with <c>IgnoreQueryFilters()</c> — an embedded reference bypasses the book filter
/// the same way a returned stat block's career reference does (§2.6: a character created with a book
/// later disabled still resolves its content) — following <c>CareerReferences.cs</c>'s batch
/// dictionary-resolve shape, extended to race/skill/talent/weapon/armour/trapping/spell/
/// insanity/injury. Refuses naming the FIRST unresolved slug and its field: an unresolved reference
/// refuses the whole write rather than persisting flagged (this story's "Ask First" resolution).
///
/// `vampire.type` and `vampire.bloodGifts[]` are deliberately NOT resolved here: no VampireType or
/// BloodGift table exists in RulesDbContext yet (NDM content is not ingested), so there is nothing
/// to resolve against. Revisit when CAP-6's vampire path lands.
/// </summary>
public static class CharacterReferenceValidator
{
    public static async Task<ErrorEnvelope?> ValidateAsync(RulesDbContext db, JsonElement root, CancellationToken ct = default)
    {
        if (TryGetString(root, "race", out var race))
        {
            var raceMiss = await FirstUnresolvedAsync([race!],
                slugs => db.Races.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug), ct);
            if (raceMiss is not null)
            {
                return Unresolved(raceMiss, "race");
            }
        }

        var careerSlugs = ExtractSlugs(root, "careerHistory", "careerSlug");
        if (careerSlugs.Count > 0)
        {
            var careers = await CareerReferences.ResolveAsync(db, careerSlugs, ct);
            var missingCareer = careerSlugs.FirstOrDefault(s => !careers.ContainsKey(s));
            if (missingCareer is not null)
            {
                return Unresolved(missingCareer, "careerHistory.careerSlug");
            }

            // A creature career is an NPC's only (2026-11-06 design): never a player character's.
            var creatureIndex = careerSlugs.FindIndex(s => careers[s].Kind == CareerRef.CreatureCareer);
            if (creatureIndex >= 0 && TryGetString(root, "kind", out var kind) && kind == "pc")
            {
                return new ErrorEnvelope(
                    "creature_career_not_for_pc", $"'{careerSlugs[creatureIndex]}' is a creature career; a player character cannot take one.",
                    $"careerHistory[{creatureIndex}].careerSlug");
            }

            // Thrall/Vampire Count/Vampire Lord: a vampire's only -- a bloodline, or a Vampire's Curse entry.
            var vampireOnly = await db.CreatureCareers.IgnoreQueryFilters()
                .Where(c => c.VampireOnly && careerSlugs.Contains(c.Slug)).Select(c => c.Slug).ToListAsync(ct);
            var vampireIndex = careerSlugs.FindIndex(vampireOnly.Contains);
            if (vampireIndex >= 0
                && !(root.TryGetProperty("vampire", out var vampire) && vampire.ValueKind == JsonValueKind.Object)
                && !await NpcStepOptions.IsVampireAsync(
                    db, null, TryGetString(root, "statBlockSlug", out var entrySlug) ? entrySlug : null, ct))
            {
                return new ErrorEnvelope(
                    "vampire_career_requires_vampire", $"Only a vampire may enter '{careerSlugs[vampireIndex]}'.",
                    $"careerHistory[{vampireIndex}].careerSlug");
            }
        }

        if (TryGetString(root, "statBlockSlug", out var statBlock)
            && !await db.StatBlocks.IgnoreQueryFilters().AnyAsync(x => x.Slug == statBlock, ct))
        {
            return Unresolved(statBlock!, "statBlockSlug");
        }

        var equipment = root.TryGetProperty("equipment", out var eq) ? eq : default;

        var checks = new (JsonElement Container, string Array, string Prop, string Field, Func<List<string>, IQueryable<string>> Query)[]
        {
            (root, "skills", "skillSlug", "skills.skillSlug",
                slugs => db.Skills.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
            (root, "talents", "talentSlug", "talents.talentSlug",
                slugs => db.Talents.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
            (root, "spells", "spellSlug", "spells.spellSlug",
                slugs => db.Spells.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
            (root, "insanities", "insanitySlug", "insanities.insanitySlug",
                slugs => db.Insanities.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
            (root, "injuries", "injurySlug", "injuries.injurySlug",
                slugs => db.PermanentInjuries.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
            (equipment, "weapons", "weaponSlug", "equipment.weapons.weaponSlug",
                slugs => db.Weapons.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
            (equipment, "armour", "armourSlug", "equipment.armour.armourSlug",
                slugs => db.Armour.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
            (equipment, "trappings", "trappingSlug", "equipment.trappings.trappingSlug",
                slugs => db.Trappings.IgnoreQueryFilters().Where(x => slugs.Contains(x.Slug)).Select(x => x.Slug)),
        };

        foreach (var check in checks)
        {
            var slugs = ExtractSlugs(check.Container, check.Array, check.Prop);
            if (slugs.Count == 0)
            {
                continue;
            }

            var missing = await FirstUnresolvedAsync(slugs, check.Query, ct);
            if (missing is not null)
            {
                return Unresolved(missing, check.Field);
            }
        }

        return await PurchaseTargetsErrorAsync(db, root, ct);
    }

    /// <summary>Every logged purchase names a real characteristic, skill or talent, so undoing it can always reverse it.</summary>
    private static async Task<ErrorEnvelope?> PurchaseTargetsErrorAsync(RulesDbContext db, JsonElement root, CancellationToken ct)
    {
        const string field = "careerHistory.purchases.target";
        var skills = new List<string>();
        var talents = new List<string>();
        var purchases = root.TryGetProperty("careerHistory", out var history) && history.ValueKind == JsonValueKind.Array
            ? history.EnumerateArray()
                .Where(e => e.ValueKind == JsonValueKind.Object && e.TryGetProperty("purchases", out var p) && p.ValueKind == JsonValueKind.Array)
                .SelectMany(e => e.GetProperty("purchases").EnumerateArray())
            : [];
        foreach (var purchase in purchases)
        {
            if (!TryGetString(purchase, "kind", out var kind) || !TryGetString(purchase, "target", out var target))
            {
                continue; // the schema names the missing field
            }

            switch (kind)
            {
                case "characteristic" when !Enum.TryParse<AdvanceKey>(target, out var key) || !Enum.IsDefined(key) || key.ToString() != target:
                    return Unresolved(target!, field);
                case "skill" or "mastery" or "specialTrainingSkill":
                    skills.Add(target!);
                    break;
                case "talent" or "specialTrainingTalent":
                    talents.Add(target!);
                    break;
            }
        }

        var missing = skills.Count == 0 ? null
            : await FirstUnresolvedAsync(skills, s => db.Skills.IgnoreQueryFilters().Where(x => s.Contains(x.Slug)).Select(x => x.Slug), ct);
        missing ??= talents.Count == 0 ? null
            : await FirstUnresolvedAsync(talents, s => db.Talents.IgnoreQueryFilters().Where(x => s.Contains(x.Slug)).Select(x => x.Slug), ct);
        return missing is null ? null : Unresolved(missing, field);
    }

    private static async Task<string?> FirstUnresolvedAsync(
        List<string> wanted, Func<List<string>, IQueryable<string>> query, CancellationToken ct)
    {
        var distinct = wanted.Distinct().ToList();
        var found = (await query(distinct).ToListAsync(ct)).ToHashSet(StringComparer.Ordinal);
        return distinct.FirstOrDefault(s => !found.Contains(s));
    }

    private static List<string> ExtractSlugs(JsonElement container, string arrayProperty, string slugProperty)
    {
        if (container.ValueKind != JsonValueKind.Object
            || !container.TryGetProperty(arrayProperty, out var array)
            || array.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        return array.EnumerateArray()
            .Select(item => TryGetString(item, slugProperty, out var slug) ? slug : null)
            .OfType<string>()
            .ToList();
    }

    private static bool TryGetString(JsonElement element, string property, out string? value)
    {
        value = element.ValueKind == JsonValueKind.Object
            && element.TryGetProperty(property, out var prop)
            && prop.ValueKind == JsonValueKind.String
            ? prop.GetString()
            : null;
        return value is not null;
    }

    private static ErrorEnvelope Unresolved(string slug, string field) => new(
        "unresolved_reference", $"'{slug}' does not resolve to a {field} row.", field);
}
