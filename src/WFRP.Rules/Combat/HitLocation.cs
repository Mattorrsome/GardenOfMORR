namespace WFRP.Rules.Combat;

/// <summary>
/// Hit-location resolution (`Combat.md` "Making an Attack" step 2).
/// </summary>
public static class HitLocation
{
    /// <summary>
    /// Reverses the digits of an attack roll to get the hit-location roll: pad to two digits
    /// (5 -&gt; "05" -&gt; 50), then reverse the pair. A roll of 100 is a special case that becomes
    /// location 1, never 00. This transforms the existing attack roll -- it is never a second roll.
    /// </summary>
    public static int ReverseRoll(int attackRoll)
    {
        if (attackRoll == 100)
        {
            return 1;
        }

        var padded = attackRoll.ToString("D2");
        return int.Parse($"{padded[1]}{padded[0]}");
    }

    /// <summary>
    /// Armour Points at a hit-location result (`Right Arm`, `Left Rear Leg`, …): the sum over every
    /// worn piece of its value for the human-body armour column that location reads. Wings read
    /// Arms -- the data model has no wing column (story 26 Design Notes); an uncovered body part is 0.
    /// </summary>
    public static int ArmourAt(string location, IEnumerable<LocationArmour> pieces) =>
        CriticalHits.CriticalLocation(location) switch
        {
            "Head" => pieces.Sum(p => p.Head),
            "Wing" or "Arm" => pieces.Sum(p => p.Arms),
            "Body" => pieces.Sum(p => p.Body),
            "Leg" => pieces.Sum(p => p.Legs),
            _ => 0,
        };
}

/// <summary>One armour piece's Armour Points per human-body armour column (stat-block
/// <c>APHead/APArms/APBody/APLegs</c> shape).</summary>
public sealed record LocationArmour(int Head, int Arms, int Body, int Legs)
{
    /// <summary>A catalogue armour row's shape: the columns it covers (`Head`, `Arms`, `Body`,
    /// `Legs`) at one Armour Points value.</summary>
    public static LocationArmour FromCoverage(IReadOnlyCollection<string> locationsCovered, int armourPoints)
    {
        int At(string column) => locationsCovered.Contains(column) ? armourPoints : 0;
        return new LocationArmour(At("Head"), At("Arms"), At("Body"), At("Legs"));
    }
}
