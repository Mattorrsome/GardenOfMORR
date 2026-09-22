using WFRP.Rules.Derived;
using WFRP.Rules.Dice;

namespace WFRP.Rules.Generation;

/// <summary>A race's Table 2-1 column, caller-projected -- `WFRP.Rules` never embeds book
/// content. Movement is race-invariant per race but is still book content, so it travels
/// with the profile rather than becoming a constant here.</summary>
public sealed record RaceCharacteristicsProfile(
    IReadOnlyDictionary<Characteristic, int> MainProfileBases,
    int Movement);

/// <summary>Step 3 of character generation (`rules-engine.md` §6): <c>2d10 + racial base</c>
/// per Main Profile characteristic. Attacks/Magic/Insanity Points are race-invariant facts
/// confirmed from `Character Rules Summary.md:71-90` (Table 2-1) -- hardcoded, never a
/// caller input, for every race, every time.</summary>
public static class CharacteristicGeneration
{
    public const int Attacks = 1;
    public const int Magic = 0;
    public const int InsanityPoints = 0;

    public static IReadOnlyDictionary<Characteristic, (int Roll, int Value)> RollMainProfile(
        RaceCharacteristicsProfile profile, IDieSource dieSource)
    {
        var result = new Dictionary<Characteristic, (int Roll, int Value)>();
        foreach (var (characteristic, racialBase) in profile.MainProfileBases)
        {
            var roll = DieExpression.Evaluate("2d10", dieSource).Total;
            result[characteristic] = (roll, racialBase + roll);
        }

        return result;
    }
}
