namespace WFRP.Rules.Derived;

/// <summary>Who is carrying the load — each uses a different Strength multiplier (`Equipment.md:14-18`).</summary>
public enum CarrierKind
{
    Standard,
    Dwarf,
    DrayAnimal,
}

/// <summary>
/// Encumbrance derivations (`rules-engine.md` §2, `Equipment.md:14-18`).
/// </summary>
public static class Encumbrance
{
    /// <summary>
    /// The carrying limit: Strength × 10 standard, × 20 for Dwarfs, × 30 for dray animals.
    /// </summary>
    public static int EncumbranceLimit(int strength, CarrierKind carrierKind)
    {
        var multiplier = carrierKind switch
        {
            CarrierKind.Standard => 10,
            CarrierKind.Dwarf => 20,
            CarrierKind.DrayAnimal => 30,
            _ => throw new ArgumentOutOfRangeException(nameof(carrierKind)),
        };
        return strength * multiplier;
    }

    /// <summary>A character or creature's own encumbrance value: (Strength + Toughness) × 10.</summary>
    public static int OwnEncumbranceValue(int strength, int toughness) => (strength + toughness) * 10;

    /// <summary>
    /// Movement penalty: -1 per full 50 points the carried total exceeds the limit,
    /// floor-divided, never positive.
    /// </summary>
    public static int MovementPenalty(int carried, int limit)
    {
        var over = carried - limit;
        return over <= 0 ? 0 : -(over / 50);
    }
}
