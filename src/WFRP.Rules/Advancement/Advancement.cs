namespace WFRP.Rules.Advancement;

/// <summary>Experience points, as the two counters story 14 stores: everything ever awarded
/// and everything ever spent. Available xp is the difference, computed, never persisted.</summary>
public sealed record XpState(int Total, int Spent)
{
    public int Available => Total - Spent;
}

/// <summary>
/// The plain, already-resolved advancement state <see cref="AdvancementEngine.Advance"/> judges a
/// purchase against: the running total advance per characteristic (never starting/current
/// split -- story 14 stores the total directly), the current career's already-projected
/// summary, and the xp counters. Never an EF entity, never a document -- <c>WFRP.Api</c> builds
/// this from a <c>CharacterDocument</c> plus <c>RulesDbContext</c> projections (AD-1).
/// </summary>
public sealed record AdvancementState(
    IReadOnlyDictionary<AdvanceKey, int> Advances,
    CareerSummary CurrentCareer,
    XpState Xp)
{
    public int AdvanceFor(AdvanceKey key) => Advances.GetValueOrDefault(key);
}

/// <summary>
/// The advancement engine (`rules-engine.md` §3, CAP-9). A single dispatcher matching
/// `rules-engine.md:5`'s <c>Advance(character, purchase) → Result&lt;Character&gt;</c> shape,
/// pattern-matching on <see cref="AdvancePurchase"/> to one internal legality check per kind.
/// Pure: no IO, no ambient state, no thrown exceptions for a game-legal refusal (AD-3).
///
/// Named <c>AdvancementEngine</c>, not <c>Advancement</c>, so callers never have to disambiguate
/// the type from the <c>WFRP.Rules.Advancement</c> namespace it lives in.
/// </summary>
public static class AdvancementEngine
{
    private const int CharacteristicAdvanceCost = 100;
    private const int SkillPurchaseCost = 100;
    private const int SkillMasteryCost = 100;
    private const int TalentPurchaseCost = 100;
    private const int CareerExitEntryCost = 100;
    private const int CareerNonExitEntryCost = 200;
    private const int SpecialTrainingCost = 200;

    private const int MasteryStep = 10;
    private const int MasteryCap = 20;

    public static Result<AdvanceOutcome> Advance(AdvancementState character, AdvancePurchase purchase) =>
        purchase switch
        {
            AdvancePurchase.CharacteristicAdvance p => AdvanceCharacteristic(character, p),
            AdvancePurchase.SkillPurchase p => PurchaseSkill(character, p),
            AdvancePurchase.SkillMastery p => PurchaseMastery(character, p),
            AdvancePurchase.TalentPurchase p => PurchaseTalent(character, p),
            AdvancePurchase.CareerEntry p => EnterCareer(character, p),
            AdvancePurchase.SpecialTraining p => PurchaseSpecialTraining(character, p),
            AdvancePurchase.FreeAdvance p => GrantFreeAdvance(character, p),
            _ => throw new ArgumentOutOfRangeException(nameof(purchase), purchase, "Unknown AdvancePurchase kind."),
        };

    private static Result<AdvanceOutcome> AdvanceCharacteristic(
        AdvancementState character, AdvancePurchase.CharacteristicAdvance purchase)
    {
        var step = AdvanceKeys.StepFor(purchase.Key);
        var current = character.AdvanceFor(purchase.Key);
        var ceiling = character.CurrentCareer.Scheme.CeilingFor(purchase.Key);

        if (current + step > ceiling)
        {
            return Result<AdvanceOutcome>.Refuse("advance-exceeds-scheme",
                $"{character.CurrentCareer.Slug}'s advance scheme allows {AdvanceKeys.Format(purchase.Key, ceiling)} " +
                $"above your Starting Profile, and you have already taken {AdvanceKeys.Format(purchase.Key, current)}.",
                $"advances.{purchase.Key}");
        }

        return ChargeXp(character, CharacteristicAdvanceCost,
            new AdvanceOutcome(CharacteristicAdvanceCost, UpdatedAdvanceTotal: current + step));
    }

    private static Result<AdvanceOutcome> PurchaseSkill(AdvancementState character, AdvancePurchase.SkillPurchase purchase)
    {
        if (!character.CurrentCareer.OfferedSkillSlugs.Contains(purchase.SkillSlug))
        {
            return Result<AdvanceOutcome>.Refuse("skill-not-offered",
                $"{character.CurrentCareer.Slug} does not offer {purchase.SkillSlug} -- buy it as Special Training instead.",
                "skillSlug");
        }

        if (purchase.AlreadyKnown)
        {
            return Result<AdvanceOutcome>.Refuse("skill-already-known",
                $"{purchase.SkillSlug} is already known.", "skillSlug");
        }

        return ChargeXp(character, SkillPurchaseCost, new AdvanceOutcome(SkillPurchaseCost));
    }

    private static Result<AdvanceOutcome> PurchaseMastery(AdvancementState character, AdvancePurchase.SkillMastery purchase)
    {
        var updated = purchase.CurrentMastery + MasteryStep;
        if (updated > MasteryCap)
        {
            return Result<AdvanceOutcome>.Refuse("mastery-cap",
                $"{purchase.SkillSlug} mastery is capped at {MasteryCap}%, and it is already at {purchase.CurrentMastery}%.",
                "mastery");
        }

        return ChargeXp(character, SkillMasteryCost, new AdvanceOutcome(SkillMasteryCost, UpdatedMastery: updated));
    }

    private static Result<AdvanceOutcome> PurchaseTalent(AdvancementState character, AdvancePurchase.TalentPurchase purchase)
    {
        if (!character.CurrentCareer.OfferedTalentSlugs.Contains(purchase.TalentSlug))
        {
            return Result<AdvanceOutcome>.Refuse("talent-not-offered",
                $"{character.CurrentCareer.Slug} does not offer {purchase.TalentSlug} -- buy it as Special Training instead.",
                "talentSlug");
        }

        return purchase.AlreadyHeld
            ? TalentAlreadyHeld(purchase.TalentSlug)
            : ChargeXp(character, TalentPurchaseCost, new AdvanceOutcome(TalentPurchaseCost));
    }

    private static Result<AdvanceOutcome> TalentAlreadyHeld(string talentSlug) =>
        Result<AdvanceOutcome>.Refuse("talent-already-held", $"{talentSlug} is already held -- a talent cannot be taken twice.", "talentSlug");

    private static Result<AdvanceOutcome> EnterCareer(AdvancementState character, AdvancePurchase.CareerEntry purchase)
    {
        var trappingsIncomplete = !purchase.TrappingsHeld;

        if (character.CurrentCareer.ExitSlugs.Contains(purchase.Target.Slug))
        {
            return ChargeXp(character, CareerExitEntryCost,
                new AdvanceOutcome(CareerExitEntryCost, TrappingsIncomplete: trappingsIncomplete));
        }

        if (purchase.Target.Tier == CareerTier.Basic)
        {
            return ChargeXp(character, CareerNonExitEntryCost,
                new AdvanceOutcome(CareerNonExitEntryCost, RequiresGmApproval: true, TrappingsIncomplete: trappingsIncomplete));
        }

        // Advanced, not an exit -- refused outright. Never falls through to the 200xp branch:
        // advanced careers "must be earned through play by progressing from Basic Careers."
        return Result<AdvanceOutcome>.Refuse("advanced-career-not-exit",
            $"{purchase.Target.Slug} is an Advanced career and is not an exit of {character.CurrentCareer.Slug} -- " +
            "Advanced careers must be earned through play by progressing from Basic Careers.",
            "targetCareerSlug");
    }

    private static Result<AdvanceOutcome> PurchaseSpecialTraining(
        AdvancementState character, AdvancePurchase.SpecialTraining purchase) =>
        purchase is { Kind: SpecialTrainingKind.Talent, AlreadyHeld: true }
            ? TalentAlreadyHeld(purchase.TargetSlug)
            : ChargeXp(character, SpecialTrainingCost, new AdvanceOutcome(SpecialTrainingCost, IsSpecialTraining: true));

    private static Result<AdvanceOutcome> GrantFreeAdvance(AdvancementState character, AdvancePurchase.FreeAdvance purchase)
    {
        if (purchase.AlreadyUsed)
        {
            return Result<AdvanceOutcome>.Refuse("free-advance-exhausted",
                "The Free Advance granted at character generation has already been used, and may only be used once.",
                "freeAdvance");
        }

        var step = AdvanceKeys.StepFor(purchase.Key);
        var current = character.AdvanceFor(purchase.Key);
        var ceiling = character.CurrentCareer.Scheme.CeilingFor(purchase.Key);

        if (current + step > ceiling)
        {
            return Result<AdvanceOutcome>.Refuse("advance-exceeds-scheme",
                $"{character.CurrentCareer.Slug}'s advance scheme allows {AdvanceKeys.Format(purchase.Key, ceiling)} " +
                $"above your Starting Profile, and you have already taken {AdvanceKeys.Format(purchase.Key, current)}.",
                $"advances.{purchase.Key}");
        }

        // Zero-cost: the Free Advance still consumes scheme headroom, but never charges xp,
        // so it bypasses ChargeXp entirely rather than calling it with a cost of 0.
        return Result<AdvanceOutcome>.Success(new AdvanceOutcome(XpCost: 0, UpdatedAdvanceTotal: current + step));
    }

    private static Result<AdvanceOutcome> ChargeXp(AdvancementState character, int cost, AdvanceOutcome outcome) =>
        cost > character.Xp.Available
            ? Result<AdvanceOutcome>.Refuse("insufficient-xp",
                $"This purchase costs {cost} xp, but only {character.Xp.Available} xp is available.", "xp")
            : Result<AdvanceOutcome>.Success(outcome);
}
