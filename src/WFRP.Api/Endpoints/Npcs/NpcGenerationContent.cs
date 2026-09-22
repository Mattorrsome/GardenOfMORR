using WFRP.Rules.Derived;
using WFRP.Rules.Generation;

namespace WFRP.Api.Endpoints.Npcs;

/// <summary>
/// <c>ponytail:</c> the literal content <see cref="NpcGenerationEndpoints"/> needs but
/// `random_table.seed.json` does not yet carry -- Table 2-1 (characteristic bases + Movement),
/// the new Sex and Race tables, and the fixed racial skill/talent grant (step 6, "fixed per
/// race", no legality question). Story 16 explicitly deferred ingesting Table 2-1 and the two new
/// tables ("whichever future story wires this engine to real data ... ingests them then"), and
/// this story's Code Map lists no ingest task either, so these stay literal constants here --
/// verbatim from `Character Rules Summary.md:71-90`, `rules-engine.md:229-230,233-234`, and the
/// WFRP2e core rulebook's racial skills/talents section, cross-checked against the slugs actually
/// in `skill.seed.json`/`talent.seed.json`. Upgrade path: ingest the three tables into
/// `RulesDbContext` (plus a race→skills/talents seed family for step 6) and delete this class in
/// favour of the same `RulesQuery` projection `WoundsFate`/`RandomTalents`/`StartingCareer`
/// already use in <see cref="NpcGenerationEndpoints"/>.
/// </summary>
internal static class NpcGenerationContent
{
    public static readonly IReadOnlyList<RandomTableEntry> SexTable =
    [
        new(1, 50, "male"),
        new(51, 100, "female"),
    ];

    /// <summary>Results are race SLUGS directly (`human`/`halfling`/`dwarf`/`wood-elf`) so the
    /// caller never needs a second name→slug resolution step the way Table 2-5's career names do.</summary>
    public static readonly IReadOnlyList<RandomTableEntry> RaceTable =
    [
        new(1, 70, "human"),
        new(71, 80, "halfling"),
        new(81, 95, "dwarf"),
        new(96, 100, "wood-elf"),
    ];

    public static RaceCharacteristicsProfile ProfileFor(Race race) => race switch
    {
        Race.Dwarf => new RaceCharacteristicsProfile(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 30, [Characteristic.BS] = 20, [Characteristic.S] = 20, [Characteristic.T] = 30,
            [Characteristic.Ag] = 10, [Characteristic.Int] = 20, [Characteristic.WP] = 20, [Characteristic.Fel] = 10,
        }, Movement: 3),

        Race.WoodElf => new RaceCharacteristicsProfile(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 20, [Characteristic.BS] = 30, [Characteristic.S] = 20, [Characteristic.T] = 20,
            [Characteristic.Ag] = 30, [Characteristic.Int] = 20, [Characteristic.WP] = 20, [Characteristic.Fel] = 20,
        }, Movement: 5),

        Race.Halfling => new RaceCharacteristicsProfile(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 10, [Characteristic.BS] = 30, [Characteristic.S] = 10, [Characteristic.T] = 10,
            [Characteristic.Ag] = 30, [Characteristic.Int] = 20, [Characteristic.WP] = 20, [Characteristic.Fel] = 30,
        }, Movement: 4),

        Race.Human => new RaceCharacteristicsProfile(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 20, [Characteristic.BS] = 20, [Characteristic.S] = 20, [Characteristic.T] = 20,
            [Characteristic.Ag] = 20, [Characteristic.Int] = 20, [Characteristic.WP] = 20, [Characteristic.Fel] = 20,
        }, Movement: 4),

        _ => throw new ArgumentOutOfRangeException(nameof(race), race, "Unknown race."),
    };

    public static (IReadOnlyList<NpcSkillDto> Skills, IReadOnlyList<NpcTalentDto> Talents) RacialGrantFor(Race race) => race switch
    {
        Race.Dwarf =>
        (
            new List<NpcSkillDto>
            {
                new("common-knowledge", "Dwarfs", 0, "race:dwarf"),
                new("consume-alcohol", null, 0, "race:dwarf"),
                new("speak-language", "Khazalid", 0, "race:dwarf"),
            },
            new List<NpcTalentDto>
            {
                new("night-vision", 1, "race:dwarf"),
                new("resistance-to-chaos", 1, "race:dwarf"),
                new("resistance-to-magic", 1, "race:dwarf"),
                new("stout-hearted", 1, "race:dwarf"),
            }
        ),

        Race.WoodElf =>
        (
            new List<NpcSkillDto>
            {
                new("common-knowledge", "Elves", 0, "race:wood-elf"),
                new("perception", null, 0, "race:wood-elf"),
                new("scale-sheer-surface", null, 0, "race:wood-elf"),
                new("silent-move", null, 0, "race:wood-elf"),
                new("speak-language", "Eltharin", 0, "race:wood-elf"),
            },
            new List<NpcTalentDto>
            {
                new("acute-hearing", 1, "race:wood-elf"),
                new("excellent-vision", 1, "race:wood-elf"),
                new("night-vision", 1, "race:wood-elf"),
            }
        ),

        Race.Halfling =>
        (
            new List<NpcSkillDto>
            {
                new("common-knowledge", "Halflings", 0, "race:halfling"),
                new("perception", null, 0, "race:halfling"),
                new("silent-move", null, 0, "race:halfling"),
                new("speak-language", "Mootish", 0, "race:halfling"),
            },
            new List<NpcTalentDto>
            {
                new("resistance-to-chaos", 1, "race:halfling"),
            }
        ),

        Race.Human =>
        (
            new List<NpcSkillDto>
            {
                new("common-knowledge", "the Empire", 0, "race:human"),
            },
            new List<NpcTalentDto>()
        ),

        _ => throw new ArgumentOutOfRangeException(nameof(race), race, "Unknown race."),
    };
}
