namespace WFRP.Rules.Dice;

/// <summary>
/// A source of die rolls, injected wherever <c>WFRP.Rules</c> needs randomness (spine AD-2).
/// No ambient randomness (<c>Random.Shared</c> etc.) appears anywhere in this library —
/// every function that needs a die takes one of these as a parameter.
/// </summary>
public interface IDieSource
{
    /// <summary>Rolls a single die with the given number of sides, returning a value in 1..sides.</summary>
    int Roll(int sides);
}
