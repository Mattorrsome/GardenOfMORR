using WFRP.Rules.Derived;

namespace WFRP.Rules.Advancement;

/// <summary>Whether a character is eligible for Shallya's Mercy at all. Vampires never are
/// (`Vampire Rules.md:35`) -- carrying this as a required parameter, checked unconditionally
/// and first, makes the exclusion structural rather than a caller-remembered check: there is
/// no path through <see cref="ShallyaMercy.Offer"/> that returns success for a vampire.</summary>
public enum CharacterKind { Standard, Vampire }

/// <summary>An accepted offer: the roll it replaces and the racial-average value it replaces it with.</summary>
public sealed record ShallyaMercyOffer(Characteristic Characteristic, int OriginalValue, int ReplacementValue);

/// <summary>
/// Shallya's Mercy (`rules-engine.md` §3): a poor Main Profile roll may be replaced with the
/// racial average, <c>base + 11</c>. Exactly once per character, ever, at generation only.
/// Pure offer/apply pair -- the "already used" bookkeeping is the caller's (story 16's), since
/// <c>WFRP.Rules</c> holds no state of its own.
///
/// Main-Profile-only is structural, not a runtime check: <paramref name="characteristic"/> is
/// typed as <see cref="Characteristic"/>, the eight-value Main Profile enum, so a Secondary
/// Profile roll (Wounds, Fate Points) cannot be passed to this function at all -- a compile-time
/// impossibility, the same treatment the advancement engine gives the forbidden IP/FP targets.
/// </summary>
public static class ShallyaMercy
{
    private const int RacialAverageRoll = 11;

    /// <param name="kind">Refuses unconditionally for <see cref="CharacterKind.Vampire"/>, before any other check.</param>
    /// <param name="characteristic">The Main Profile characteristic the roll was for.</param>
    /// <param name="racialBase">The racial base value the roll is added to.</param>
    /// <param name="roll">The 2d10 roll that produced the current value (<c>racialBase + roll</c>).</param>
    /// <param name="alreadyUsed">Whether this character has already spent its one lifetime use.</param>
    public static Result<ShallyaMercyOffer> Offer(
        CharacterKind kind,
        Characteristic characteristic,
        int racialBase,
        int roll,
        bool alreadyUsed)
    {
        if (kind == CharacterKind.Vampire)
        {
            return Result<ShallyaMercyOffer>.Refuse("shallya-mercy-vampire",
                "Vampires do not receive Shallya's Mercy.", "kind");
        }

        if (alreadyUsed)
        {
            return Result<ShallyaMercyOffer>.Refuse("shallya-mercy-exhausted",
                "Shallya's Mercy applies exactly once per character, ever, and this character has already used it.",
                "shallyaMercy");
        }

        if (roll >= RacialAverageRoll)
        {
            return Result<ShallyaMercyOffer>.Refuse("shallya-mercy-not-an-increase",
                $"Shallya's Mercy would replace a roll of {roll} with the racial average of {RacialAverageRoll}, " +
                "which is not an increase.",
                "roll");
        }

        return Result<ShallyaMercyOffer>.Success(new ShallyaMercyOffer(
            characteristic, racialBase + roll, racialBase + RacialAverageRoll));
    }

    /// <summary>Applies an already-offered mercy, returning the replacement value.</summary>
    public static int Apply(ShallyaMercyOffer offer) => offer.ReplacementValue;
}
