namespace WFRP.Rules.Derived;

/// <summary>The eight WFRP2e characteristics.</summary>
public enum Characteristic
{
    WS,
    BS,
    S,
    T,
    Ag,
    Int,
    WP,
    Fel,
}

/// <summary>
/// Derived characteristic and skill values (`rules-engine.md` §2).
/// </summary>
public static class Characteristics
{
    /// <summary>Strength Bonus: the first digit of Strength.</summary>
    public static int StrengthBonus(int strength) => strength / 10;

    /// <summary>Toughness Bonus: the first digit of Toughness.</summary>
    public static int ToughnessBonus(int toughness) => toughness / 10;

    /// <summary>Current characteristic value: starting value plus advances taken.</summary>
    public static int CurrentCharacteristic(int starting, int advances) => starting + advances;

    /// <summary>
    /// A skill's effective value: characteristic plus mastery
    /// (`Character Rules Summary.md:300`; mastery is 0, 10, or 20).
    /// </summary>
    public static int EffectiveSkillValue(int characteristic, int mastery) => characteristic + mastery;
}
