namespace WFRP.Rules.Generation;

/// <summary>The four playable races Character Creation Tables 2-1 through 2-5 key by
/// (`rules-engine.md:239`). Wood Elf is first-class -- never a derived label over a
/// generic Elf.</summary>
public enum Race { Human, Halfling, Dwarf, WoodElf }

/// <summary>Race-tied universal game-mechanic constants, same category as
/// `AdvanceKeys.StepFor` -- true regardless of sourcebook, never caller data
/// (`Character Rules Summary.md:109-135`, Table 2-4).</summary>
public static class RaceFacts
{
    public static int RandomTalentCount(Race race) => race switch
    {
        Race.Human => 2,
        Race.Halfling => 1,
        Race.Dwarf => 0,
        Race.WoodElf => 0,
        _ => throw new ArgumentOutOfRangeException(nameof(race), race, "Unknown race."),
    };
}
