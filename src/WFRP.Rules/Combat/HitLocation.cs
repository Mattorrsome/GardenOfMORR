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
}
