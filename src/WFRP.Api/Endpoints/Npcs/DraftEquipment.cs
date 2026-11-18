using Microsoft.EntityFrameworkCore;
using WFRP.Api.Characters;
using WFRP.Api.Data.Rules;

namespace WFRP.Api.Endpoints.Npcs;

/// <summary>A draft's chosen career trappings, shaped like the saved stat block's equipment so the
/// builders' previews show them exactly as the saved character will (2026-11-18).</summary>
public sealed record DraftEquipmentDto(
    IReadOnlyList<CharacterWeaponDto> Weapons, IReadOnlyList<CharacterArmourDto> Armour, IReadOnlyList<CharacterTrappingDto> Trappings);

/// <summary>
/// Builds <see cref="DraftEquipmentDto"/> from a draft's chosen career trapping options, the same
/// way the client writes them on Save: each linked row once, then the printed text the links leave
/// over (or an unlinked option's whole text) once. Weapon damage comes from the draft's current SB.
/// </summary>
internal static class DraftEquipment
{
    public static async Task<DraftEquipmentDto> BuildAsync(
        RulesDbContext db, IEnumerable<NpcChoiceGroupDto> groups, int? strengthBonus, CancellationToken ct)
    {
        var chosen = groups.Where(g => g.Kind == "trapping")
            .Select(g => g.Options.FirstOrDefault(o => o.Key == g.ChosenSlug))
            .OfType<NpcChoiceGroupOptionDto>()
            .ToList();
        var items = chosen.SelectMany(o => o.Items ?? []).DistinctBy(i => (i.Kind, i.Slug)).ToList();
        List<string> Slugs(string kind) => [.. items.Where(i => i.Kind == kind).Select(i => i.Slug)];

        var weaponSlugs = Slugs("weapon");
        var weapons = await db.Weapons
            .Include(w => w.QualityLinks).ThenInclude(l => l.Quality).ThenInclude(q => q.SourceBook)
            .Where(w => weaponSlugs.Contains(w.Slug)).ToDictionaryAsync(w => w.Slug, ct);
        var armourSlugs = Slugs("armour");
        var armour = await db.Armour.Where(a => armourSlugs.Contains(a.Slug)).ToDictionaryAsync(a => a.Slug, ct);

        var texts = chosen.Select(o => o.Items is { Count: > 0 } ? o.Remainder : o.Label).OfType<string>().Distinct();
        return new DraftEquipmentDto(
            [.. items.Where(i => i.Kind == "weapon").Select(i => CharacterStatBlockProjection.WeaponDto(
                i.Slug, weapons.GetValueOrDefault(i.Slug), i.Craftsmanship ?? "Common", false, strengthBonus, null))],
            [.. items.Where(i => i.Kind == "armour").Select(i => CharacterStatBlockProjection.ArmourDto(
                i.Slug, armour.GetValueOrDefault(i.Slug), i.Craftsmanship ?? "Common", null))],
            [.. items.Where(i => i.Kind == "trapping").Select(i => new CharacterTrappingDto(i.Slug, i.Name, i.Quantity, null)),
             .. texts.Select(t => new CharacterTrappingDto("", t, 1, null))]);
    }
}
