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
                new("gossip", null, 0, "race:human"),
                new("speak-language", "Reikspiel", 0, "race:human"),
            },
            new List<NpcTalentDto>()
        ),

        _ => throw new ArgumentOutOfRangeException(nameof(race), race, "Unknown race."),
    };

    // ---- Vampires (NDM Chapter VII, story 18) -------------------------------------------------
    // `NDM:7-2` (Vampire Characteristic Generation) has no roll dimension -- same DW-11 treatment
    // as `WFRPCore:2-1` above: a formula-per-bloodline grid, hardcoded here, verbatim from
    // `Vampire Rules.md:37-56`. `NDM:7-1`/`7-3`/`7-4` ARE real `RandomTable` rows and are read via
    // `RulesDbContext` in `NpcGenerationEndpoints`, not duplicated here.

    /// <summary>The six bloodline slugs `NDM:7-1`'s Type values slugify to -- pinned identical to
    /// `NDM:7-3`/`7-4`'s column keys by the ingest's own cross-check assertion.</summary>
    public static readonly IReadOnlyList<string> VampireBloodlineSlugs =
        ["blood-dragon", "lahmian", "necrarch", "strigoi", "von-carstein", "independent"];

    /// <summary>`NDM:7-1`'s `Result` is the bloodline's printed name, not a slug (unlike
    /// `RaceTable`'s results) -- this is the one name-&gt;slug step the vampire branch needs that
    /// no other step does.</summary>
    public static string VampireBloodlineSlugFor(string typeName) => typeName switch
    {
        "Blood Dragon" => "blood-dragon",
        "Lahmian" => "lahmian",
        "Necrarch" => "necrarch",
        "Strigoi" => "strigoi",
        "Von Carstein" => "von-carstein",
        "Independent" => "independent",
        _ => throw new ArgumentOutOfRangeException(nameof(typeName), typeName, "Unknown NDM:7-1 vampire type."),
    };

    /// <summary>Table 7-2's Main Profile bases + Movement, by bloodline slug. `RollMainProfile`
    /// (`CharacteristicGeneration`) is reused unchanged against this -- the record is structurally
    /// "8 characteristic bases + Movement," nothing ties it to race semantically.</summary>
    public static RaceCharacteristicsProfile VampireProfileFor(string bloodlineSlug) => bloodlineSlug switch
    {
        "blood-dragon" => new(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 60, [Characteristic.BS] = 30, [Characteristic.S] = 50, [Characteristic.T] = 50,
            [Characteristic.Ag] = 50, [Characteristic.Int] = 30, [Characteristic.WP] = 60, [Characteristic.Fel] = 30,
        }, Movement: 6),

        "lahmian" => new(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 50, [Characteristic.BS] = 30, [Characteristic.S] = 50, [Characteristic.T] = 50,
            [Characteristic.Ag] = 50, [Characteristic.Int] = 30, [Characteristic.WP] = 60, [Characteristic.Fel] = 50,
        }, Movement: 6),

        "necrarch" => new(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 40, [Characteristic.BS] = 30, [Characteristic.S] = 50, [Characteristic.T] = 50,
            [Characteristic.Ag] = 50, [Characteristic.Int] = 40, [Characteristic.WP] = 60, [Characteristic.Fel] = 5,
        }, Movement: 6),

        "strigoi" => new(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 50, [Characteristic.BS] = 20, [Characteristic.S] = 50, [Characteristic.T] = 50,
            [Characteristic.Ag] = 50, [Characteristic.Int] = 30, [Characteristic.WP] = 50, [Characteristic.Fel] = 10,
        }, Movement: 6),

        "von-carstein" => new(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 60, [Characteristic.BS] = 30, [Characteristic.S] = 50, [Characteristic.T] = 50,
            [Characteristic.Ag] = 50, [Characteristic.Int] = 30, [Characteristic.WP] = 60, [Characteristic.Fel] = 40,
        }, Movement: 6),

        "independent" => new(new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 40, [Characteristic.BS] = 20, [Characteristic.S] = 40, [Characteristic.T] = 40,
            [Characteristic.Ag] = 40, [Characteristic.Int] = 30, [Characteristic.WP] = 50, [Characteristic.Fel] = 30,
        }, Movement: 5),

        _ => throw new ArgumentOutOfRangeException(nameof(bloodlineSlug), bloodlineSlug, "Unknown vampire bloodline."),
    };

    /// <summary>Table 7-2's Attacks/Magic row, by bloodline -- bloodline-VARIANT, unlike
    /// <see cref="CharacteristicGeneration.Attacks"/>/<see cref="CharacteristicGeneration.Magic"/>,
    /// which are race-invariant constants and must NOT be reused for vampires.</summary>
    public static (int Attacks, int Magic) VampireSecondaryFor(string bloodlineSlug) => bloodlineSlug switch
    {
        "blood-dragon" => (3, 1),
        "lahmian" => (2, 1),
        "necrarch" => (2, 2),
        "strigoi" => (2, 1),
        "von-carstein" => (2, 1),
        "independent" => (1, 0),
        _ => throw new ArgumentOutOfRangeException(nameof(bloodlineSlug), bloodlineSlug, "Unknown vampire bloodline."),
    };

    // Blood Gift slugs cross-checked against `blood_gift.seed.json` -- some collided with an
    // existing corpus slug and were AD-4-qualified `ndm:...` by the ingest; others weren't.
    public const string VampireBloodDrainGift = "ndm:blood-drain";
    public const string VampireNaturalNecromancerGift = "ndm:natural-necromancer";
    public const string VampiresCurseGift = "vampires-curse";
    public const string VampirePassForHumanGift = "ndm:pass-for-human";

    /// <summary>`Vampire Rules.md:90-97`'s randomised-method "Common Traits" Blood Gift grant,
    /// before any `NDM:7-4` roll: the 3 always-granted gifts, plus Blood Dragon/Lahmian/Von
    /// Carstein's fixed Pass for Human (Necrarch/Strigoi/Independent get none fixed here -- theirs
    /// is entirely the rolled column(s)).</summary>
    public static IReadOnlyList<string> VampireFixedBloodGiftsFor(string bloodlineSlug)
    {
        List<string> gifts = [VampireBloodDrainGift, VampireNaturalNecromancerGift, VampiresCurseGift];
        if (bloodlineSlug is "blood-dragon" or "lahmian" or "von-carstein")
        {
            gifts.Add(VampirePassForHumanGift);
        }

        return gifts;
    }

    /// <summary>`Vampire Rules.md:90`'s randomised-method "Common Traits" trait-TALENT grant (the
    /// Blood Gifts are a separate, non-talent slug family -- see <see cref="VampireFixedBloodGiftsFor"/>):
    /// Keen Senses/Natural Weapons/Night Vision/Undead always, plus Frightening for every bloodline
    /// except Necrarch, which gets Terrifying instead. Slugs cross-checked against
    /// `talent.seed.json`. Granted via the same <see cref="NpcTalentDto"/> shape
    /// <see cref="RacialGrantFor"/> uses.</summary>
    public static IReadOnlyList<NpcTalentDto> VampireTraitTalentsFor(string bloodlineSlug)
    {
        var source = $"vampire:{bloodlineSlug}";
        return
        [
            new("keen-senses", 1, source),
            new("natural-weapons", 1, source),
            new("night-vision", 1, source),
            new("undead", 1, source),
            new(bloodlineSlug == "necrarch" ? "terrifying" : "frightening", 1, source),
        ];
    }
}
