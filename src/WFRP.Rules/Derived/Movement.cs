namespace WFRP.Rules.Derived;

/// <summary>Movement figures in yards/round: Disengage M×2, Charge M×4, Run M×6
/// (`Combat.md` Table 6-1); leaps from the character sheet's printed formulas.</summary>
public sealed record MovementRates(int Move, int Armoured, int Disengage, int Charge, int Run, int RunningLeap, int StandingLeap);

public static class Movement
{
    public static MovementRates Rates(int movement, int strengthBonus, bool armourPenalty) => new(
        movement,
        armourPenalty ? movement - 1 : movement,
        movement * 2,
        movement * 4,
        movement * 6,
        movement + strengthBonus,
        (movement + strengthBonus) / 2);

    /// <summary>Heavy armour costs -1 Movement (`Equipment.md:383`); a helmet alone is exempt
    /// (`Equipment.md:395`); the Sturdy talent ignores it.</summary>
    public static bool HasArmourPenalty(IEnumerable<(string Type, string Slug)> wornArmour, bool sturdy) =>
        !sturdy && wornArmour.Any(a => a.Type == "Heavy" && a.Slug != "helmet");
}
