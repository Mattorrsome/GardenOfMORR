using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Rules.Advancement;
using WFRP.Rules.Generation;

namespace WFRP.Api.Endpoints.Npcs;

public sealed record NpcOption(string Slug, string Name);

public sealed record NpcRange(int Min, int Max);

/// <summary>Each NPC Maker step's legal values for the draft's race / bloodline / career --
/// exactly what that step's roll can produce, read from the same tables the dice use, so a hand
/// pick (EXPERIENCE.md "Override") is never something the rules couldn't have rolled. The one
/// exception is <see cref="OtherCareers"/>: the spec's own key flow overrides a rolled Outlaw to
/// Outlaw Chief, so any career is pickable, Table 2-5's listed first. <see cref="CreatureCareers"/>
/// are offered to every NPC; the vampire-only ones only to a vampire.</summary>
public sealed record NpcStepOptionsDto(
    IReadOnlyList<string> Sexes,
    IReadOnlyList<string> Races,
    IReadOnlyDictionary<string, NpcRange>? Characteristics,
    IReadOnlyList<int>? Wounds,
    IReadOnlyList<int>? Fate,
    int RandomTalentCount,
    IReadOnlyList<NpcOption> RandomTalents,
    IReadOnlyList<NpcOption> StartingCareers,
    IReadOnlyList<NpcOption> OtherCareers,
    IReadOnlyList<string> FreeAdvanceKeys,
    IReadOnlyList<NpcOption> CreatureCareers);

internal static class NpcStepOptions
{
    private static readonly string[] Sexes = ["male", "female"];
    private static readonly string[] Races = ["human", "halfling", "dwarf", "wood-elf"];

    /// <summary>The single source of what a step may be set to -- the options endpoint returns it,
    /// and <c>/api/npcs/generate</c> validates explicit picks against it.</summary>
    public static async Task<(NpcStepOptionsDto? Options, ErrorEnvelope? Error)> LoadAsync(
        RulesDbContext db, string? race, string? vampireType, string? careerSlug, string? statBlockSlug, CancellationToken ct)
    {
        Race raceEnum = default;
        if (race is not null && !NpcGenerationEndpoints.TryParseRace(race, out raceEnum))
        {
            return (null, new ErrorEnvelope("unknown_race", $"'{race}' is not a playable race.", "race"));
        }

        if (vampireType is not null && !NpcGenerationContent.VampireBloodlineSlugs.Contains(vampireType))
        {
            return (null, new ErrorEnvelope("unknown_bloodline", $"'{vampireType}' is not a vampire bloodline.", "vampireType"));
        }

        if (careerSlug is not null && !await db.Careers.AnyAsync(c => c.Slug == careerSlug, ct)
            && !await db.CreatureCareers.AnyAsync(c => c.Slug == careerSlug, ct))
        {
            return (null, new ErrorEnvelope("career_not_found", $"No career with slug '{careerSlug}'.", "careerSlug"));
        }

        Dictionary<string, NpcRange>? characteristics = null;
        IReadOnlyList<int>? wounds = null, fate = null;
        var talentCount = 0;
        IReadOnlyList<NpcOption> talents = [], starting = [];
        if (race is not null)
        {
            var profile = vampireType is not null
                ? NpcGenerationContent.VampireProfileFor(vampireType)
                : NpcGenerationContent.ProfileFor(raceEnum);
            // 2d10 + base (CharacteristicGeneration.RollMainProfile).
            characteristics = profile.MainProfileBases.ToDictionary(
                kv => kv.Key.ToString(), kv => new NpcRange(kv.Value + 2, kv.Value + 20));

            if (vampireType is not null)
            {
                wounds = Numbers(await NpcGenerationEndpoints.ProjectTableAsync(db, "NDM:7-3", vampireType, ct));
                fate = [0]; // Table 7-2: no Fate for any bloodline.
            }
            else
            {
                wounds = Numbers(await NpcGenerationEndpoints.ProjectTableAsync(db, "WFRPCore:2-2", race, ct));
                fate = Numbers(await NpcGenerationEndpoints.ProjectTableAsync(db, "WFRPCore:2-3", race, ct));
            }

            talentCount = RaceFacts.RandomTalentCount(raceEnum);
            if (talentCount > 0)
            {
                var names = Results(await NpcGenerationEndpoints.ProjectTableAsync(db, "WFRPCore:2-4", race, ct));
                talents = await db.Talents.Where(t => names.Contains(t.Name))
                    .OrderBy(t => t.Name).Select(t => new NpcOption(t.Slug, t.Name)).ToListAsync(ct);
            }

            var careerNames = Results(await NpcGenerationEndpoints.ProjectTableAsync(db, "WFRPCore:2-5", race, ct));
            starting = await db.Careers.Where(c => careerNames.Contains(c.Name))
                .OrderBy(c => c.Name).Select(c => new NpcOption(c.Slug, c.Name)).ToListAsync(ct);
        }

        var startingSlugs = starting.Select(c => c.Slug).ToList();
        var others = await db.Careers.Where(c => !startingSlugs.Contains(c.Slug))
            .OrderBy(c => c.Name).Select(c => new NpcOption(c.Slug, c.Name)).ToListAsync(ct);

        IReadOnlyList<string> freeAdvanceKeys = [];
        if (careerSlug is not null && await NpcGenerationEndpoints.BuildCareerSchemeAsync(db, careerSlug, ct) is { } scheme)
        {
            freeAdvanceKeys = [.. Enum.GetValues<AdvanceKey>()
                .Where(k => scheme.CeilingFor(k) >= AdvanceKeys.StepFor(k))
                .Select(k => k.ToString())];
        }

        var vampire = await IsVampireAsync(db, vampireType, statBlockSlug, ct);
        var creatureCareers = await db.CreatureCareers.Where(c => vampire || !c.VampireOnly)
            .OrderBy(c => c.Name).Select(c => new NpcOption(c.Slug, c.Name)).ToListAsync(ct);

        return (new NpcStepOptionsDto(Sexes, Races, characteristics, wounds, fate, talentCount, talents,
            starting, others, freeAdvanceKeys, creatureCareers), null);
    }

    /// <summary>A vampire bloodline, or a bestiary entry carrying the Vampire's Curse -- the one rule
    /// on exactly the vampire stat blocks (faction and race can't tell a vampire from a zombie).
    /// Ignores the book filter: the draft already holds that stat block.</summary>
    internal static async Task<bool> IsVampireAsync(
        RulesDbContext db, string? vampireType, string? statBlockSlug, CancellationToken ct) =>
        vampireType is not null
        || (statBlockSlug is not null && await db.StatBlockSpecialRules.IgnoreQueryFilters()
            .AnyAsync(r => r.StatBlock.Slug == statBlockSlug && r.SpecialRule.Slug == VampiresCurse, ct));

    private const string VampiresCurse = "vampire-s-curse";

    private static List<string> Results(IReadOnlyList<RandomTableEntry> entries) =>
        [.. entries.Select(e => e.Result).Distinct()];

    private static IReadOnlyList<int> Numbers(IReadOnlyList<RandomTableEntry> entries) =>
        [.. entries.Select(e => int.TryParse(e.Result, out var n) ? n : (int?)null)
            .OfType<int>().Distinct().Order()];
}
