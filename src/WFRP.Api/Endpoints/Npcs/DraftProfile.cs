using Microsoft.EntityFrameworkCore;
using WFRP.Api.Characters;
using WFRP.Api.Data.Rules;
using WFRP.Rules.Derived;

namespace WFRP.Api.Endpoints.Npcs;

/// <summary>
/// A generation draft's current profile, shared by the NPC and PC generators: the roll, plus the
/// Starting Profile bonuses of the talents the draft holds (2026-11-17), plus its advances; SB/TB
/// from the current S/T, else the roll's. The roll itself stays untouched (Shallya's Mercy reads it).
/// A bestiary entry's talents are passed in with their <c>statblock:</c> source, so they -- and the
/// same talent chosen from a career -- add nothing: its printed profile already includes them.
/// </summary>
internal static class DraftProfile
{
    public static async Task<NpcCharacteristicsDto> CurrentAsync(
        RulesDbContext db, NpcCharacteristicsDto rolled, IReadOnlyDictionary<string, int> advances,
        IEnumerable<HeldTalent> talents, CancellationToken ct)
    {
        var held = talents.ToList();
        var slugs = held.Select(t => t.Slug).Distinct().ToList();
        var catalog = CharacterProfile.Catalog(await db.Talents.Include(t => t.ProfileBonuses).Where(t => slugs.Contains(t.Slug)).ToListAsync(ct));
        var starting = StartingProfile.Apply(Rolled(rolled), StartingProfile.BonusesFor(held, catalog).Select(b => b.Bonus));

        int? Cur(string key) => starting[key] is int v ? Characteristics.CurrentCharacteristic(v, advances.GetValueOrDefault(key)) : null;
        var s = Cur("S");
        var t = Cur("T");
        return new NpcCharacteristicsDto(
            Cur("WS"), Cur("BS"), s, t, Cur("Ag"), Cur("Int"), Cur("WP"), Cur("Fel"), Cur("A"), Cur("W"),
            s is int sv ? Characteristics.StrengthBonus(sv) : rolled.SB, t is int tv ? Characteristics.ToughnessBonus(tv) : rolled.TB,
            Cur("M"), Cur("Mag"), Cur("IP"), Cur("FP"));
    }

    /// <summary>The Advancement profile table's rows for a draft (2026-11-23): Advance is the draft career's
    /// ceilings, or a creature career's package; empty without a career. Null until a race is rolled.</summary>
    public static async Task<IReadOnlyList<ProfileRowDto>?> RowsAsync(
        RulesDbContext db, string? race, NpcCharacteristicsDto rolled, IReadOnlyDictionary<string, int> advances,
        IEnumerable<HeldTalent> talents, string? careerSlug, CancellationToken ct)
    {
        if (race is null)
        {
            return null;
        }

        var held = talents.ToList();
        var slugs = held.Select(t => t.Slug).Distinct().ToList();
        var rows = await db.Talents.Include(t => t.ProfileBonuses)
            .Where(t => slugs.Contains(t.Slug) && t.ProfileBonuses.Any()).ToListAsync(ct);
        Dictionary<string, int> ceilings = careerSlug is null ? [] : await db.CareerAdvances.Where(a => a.Career.Slug == careerSlug)
            .ToDictionaryAsync(a => a.Stat, a => a.Value, ct);
        if (careerSlug is not null && ceilings.Count == 0)
        {
            ceilings = await db.CreatureCareerAdvances.Where(a => a.CreatureCareer.Slug == careerSlug)
                .ToDictionaryAsync(a => a.Stat, a => a.Value, ct);
        }

        return ProfileTable.Rows(
            Rolled(rolled), StartingProfile.BonusesFor(held, CharacterProfile.Catalog(rows)), rows.ToDictionary(t => t.Slug, t => t.Name),
            advances, ceilings);
    }

    private static Dictionary<string, int?> Rolled(NpcCharacteristicsDto rolled) => new()
    {
        ["WS"] = rolled.WS, ["BS"] = rolled.BS, ["S"] = rolled.S, ["T"] = rolled.T, ["Ag"] = rolled.Ag,
        ["Int"] = rolled.Int, ["WP"] = rolled.WP, ["Fel"] = rolled.Fel, ["A"] = rolled.A, ["W"] = rolled.W,
        ["M"] = rolled.M, ["Mag"] = rolled.Mag, ["IP"] = rolled.IP, ["FP"] = rolled.FP,
    };

    /// <summary>The talents a draft holds for the Starting Profile: racial, random and chosen career
    /// talents, plus a bestiary entry's (which grant nothing, see <see cref="StartingProfile.BonusesFor"/>).</summary>
    public static IEnumerable<HeldTalent> HeldTalents(
        IEnumerable<NpcTalentDto> racialTalents, IEnumerable<string> randomTalents, IEnumerable<NpcChoiceGroupDto> careerChoiceGroups,
        IEnumerable<NpcTalentDto>? entryTalents = null) =>
        racialTalents.Select(t => t.TalentSlug)
            .Concat(randomTalents)
            .Concat(careerChoiceGroups.Where(g => g.Kind == "talent" && g.ChosenSlug is not null).Select(g => g.ChosenSlug!))
            .Select(slug => new HeldTalent(slug, null))
            .Concat((entryTalents ?? []).Select(t => new HeldTalent(t.TalentSlug, t.Source)));
}
