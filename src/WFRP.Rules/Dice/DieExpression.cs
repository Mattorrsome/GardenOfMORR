using System.Text.RegularExpressions;

namespace WFRP.Rules.Dice;

/// <summary>
/// A structured die roll result: the individual dice shown, and the total after any
/// flat modifier. Never a bare number — every roll in <c>WFRP.Rules</c> returns this.
/// </summary>
public sealed record DiceRoll(IReadOnlyList<int> Dice, int Total);

/// <summary>
/// Parses and evaluates the dice notations printed in the book: <c>d100</c>, <c>1d10</c>,
/// <c>2d10+30</c>, <c>+X%</c> / <c>-X%</c>, and <c>+1d10%</c>.
/// </summary>
public static partial class DieExpression
{
    [GeneratedRegex(@"^(?<sign>[+-])?(?<count>\d+)?(?:d(?<sides>\d+))?(?<mod>[+-]\d+)?(?<pct>%)?$")]
    private static partial Regex NotationPattern();

    /// <summary>
    /// Evaluates a dice-notation string against the given die source, returning the
    /// dice shown and the total. Throws <see cref="FormatException"/> for a notation
    /// matching none of the printed shapes — a data-corruption bug, not a game outcome.
    /// </summary>
    public static DiceRoll Evaluate(string notation, IDieSource dieSource)
    {
        ArgumentNullException.ThrowIfNull(notation);
        ArgumentNullException.ThrowIfNull(dieSource);

        var trimmed = notation.Trim();
        var match = NotationPattern().Match(trimmed);
        if (!match.Success || (!match.Groups["sides"].Success && !match.Groups["count"].Success))
        {
            throw new FormatException($"'{notation}' is not a recognised dice notation.");
        }

        var negative = match.Groups["sign"].Value == "-";
        var modifier = match.Groups["mod"].Success ? int.Parse(match.Groups["mod"].Value) : 0;

        if (!match.Groups["sides"].Success)
        {
            // Bare literal, e.g. "+5%" / "-5%": no dice rolled.
            var literal = int.Parse(match.Groups["count"].Value);
            var literalTotal = negative ? -literal : literal;
            return new DiceRoll(Array.Empty<int>(), literalTotal + modifier);
        }

        var sides = int.Parse(match.Groups["sides"].Value);
        var count = match.Groups["count"].Success ? int.Parse(match.Groups["count"].Value) : 1;

        var dice = new List<int>(count);
        for (var i = 0; i < count; i++)
        {
            dice.Add(dieSource.Roll(sides));
        }

        var sum = dice.Sum();
        var total = (negative ? -sum : sum) + modifier;
        return new DiceRoll(dice, total);
    }
}
