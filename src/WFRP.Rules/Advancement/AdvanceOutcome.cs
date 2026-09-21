namespace WFRP.Rules.Advancement;

/// <summary>
/// The success value of an <see cref="Advancement.Advance"/> call: the xp the purchase cost,
/// whichever updated total the purchase kind produced, and the three "permitted and flagged,
/// never gated" markers (`rules-engine.md` §3) -- each defaults false and is set true only on
/// the branch that earns it.
/// </summary>
public sealed record AdvanceOutcome(
    int XpCost,
    int? UpdatedAdvanceTotal = null,
    int? UpdatedMastery = null,
    bool RequiresGmApproval = false,
    bool IsSpecialTraining = false,
    bool TrappingsIncomplete = false);
