namespace WFRP.Rules.Advancement;

/// <summary>
/// The success value of an <see cref="Advancement.Advance"/> call: the xp the purchase cost,
/// whichever updated total the purchase kind produced, the two "permitted and flagged, never
/// gated" markers (`rules-engine.md` §3), and the log entry the caller appends to the current
/// career's purchases (null for a career entry and the Free Advance, which are not logged).
/// </summary>
public sealed record AdvanceOutcome(
    int XpCost,
    int? UpdatedAdvanceTotal = null,
    int? UpdatedMastery = null,
    bool RequiresGmApproval = false,
    bool IsSpecialTraining = false,
    LoggedPurchase? Logged = null);
