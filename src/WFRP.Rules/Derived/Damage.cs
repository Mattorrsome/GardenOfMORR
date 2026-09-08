using System.Text.RegularExpressions;

namespace WFRP.Rules.Derived;

/// <summary>
/// Damage formula evaluation and damage reduction (`rules-engine.md` §2).
/// </summary>
public static partial class Damage
{
    [GeneratedRegex(@"^SB(?<mod>[+-]\d+)?$")]
    private static partial Regex StrengthBonusFormula();

    [GeneratedRegex(@"^\d+$")]
    private static partial Regex FlatIntegerFormula();

    /// <summary>
    /// Evaluates a stored <c>DamageFormula</c> string against an attacker's Strength Bonus.
    /// Accepts both printed shapes: <c>SB</c> / <c>SB+N</c> / <c>SB-N</c> for melee and thrown
    /// weapons, and a bare non-negative integer literal for missile weapons (`data-model.md` §1.3).
    /// Anything else throws — story 8 already schema-validated every stored formula, so a string
    /// matching neither shape is data corruption, not a game-rule outcome.
    /// </summary>
    public static int EvaluateDamageFormula(string formula, int strengthBonus)
    {
        ArgumentNullException.ThrowIfNull(formula);
        var trimmed = formula.Trim();

        var sbMatch = StrengthBonusFormula().Match(trimmed);
        if (sbMatch.Success)
        {
            var modifier = sbMatch.Groups["mod"].Success ? int.Parse(sbMatch.Groups["mod"].Value) : 0;
            return strengthBonus + modifier;
        }

        if (FlatIntegerFormula().IsMatch(trimmed))
        {
            return int.Parse(trimmed);
        }

        throw new FormatException(
            $"'{formula}' matches neither the SB-relative nor flat-integer DamageFormula shape.");
    }

    /// <summary>
    /// Damage that gets through: <c>max(0, damage - tb - armourPoints)</c>. This is the whole
    /// function — it does not know which armour-point value applies (e.g. armour counting
    /// double against unarmed attacks is story 19's concern; the caller decides what to pass).
    /// </summary>
    public static int DamageTaken(int damage, int tb, int armourPoints) =>
        Math.Max(0, damage - tb - armourPoints);
}
