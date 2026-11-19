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
        var starting = StartingProfile.Apply(
            new Dictionary<string, int?>
            {
                ["WS"] = rolled.WS, ["BS"] = rolled.BS, ["S"] = rolled.S, ["T"] = rolled.T, ["Ag"] = rolled.Ag,
                ["Int"] = rolled.Int, ["WP"] = rolled.WP, ["Fel"] = rolled.Fel, ["A"] = rolled.A, ["W"] = rolled.W,
                ["M"] = rolled.M, ["Mag"] = rolled.Mag, ["IP"] = rolled.IP, ["FP"] = rolled.FP,
            },
            StartingProfile.BonusesFor(held, catalog).Select(b => b.Bonus));

        int? Cur(string key) => starting[key] is int v ? Characteristics.CurrentCharacteristic(v, advances.GetValueOrDefault(key)) : null;
        var s = Cur("S");
        var t = Cur("T");
        return new NpcCharacteristicsDto(
            Cur("WS"), Cur("BS"), s, t, Cur("Ag"), Cur("Int"), Cur("WP"), Cur("Fel"), Cur("A"), Cur("W"),
            s is int sv ? Characteristics.StrengthBonus(sv) : rolled.SB, t is int tv ? Characteristics.ToughnessBonus(tv) : rolled.TB,
            Cur("M"), Cur("Mag"), Cur("IP"), Cur("FP"));
    }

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
