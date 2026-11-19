using WFRP.Rules.Advancement;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Covers every row of story 15's I/O & Edge-Case Matrix (`rules-engine.md` §3),
/// including the worked scheme-ordering example in both orders.</summary>
public class AdvancementTests
{
    private static readonly XpState AmpleXp = new(Total: 1000, Spent: 0);

    private static CareerSummary Career(
        string slug,
        CareerTier tier,
        Dictionary<AdvanceKey, int> scheme,
        string[]? exits = null,
        string[]? offeredSkills = null,
        string[]? offeredTalents = null) =>
        new(slug, tier, (exits ?? []).ToHashSet(), new CareerScheme(scheme),
            (offeredSkills ?? []).ToHashSet(), (offeredTalents ?? []).ToHashSet());

    [Fact]
    public void CharacteristicAdvance_WithinScheme_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var state = new AdvancementState(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 5 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.True(result.IsSuccess);
        Assert.Equal(10, result.Value.UpdatedAdvanceTotal);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void CharacteristicAdvance_ExceedsScheme_RefusesNamingCeiling()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var state = new AdvancementState(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.False(result.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", result.Refusal!.Code);
        Assert.Contains("WS +10%", result.Refusal.Message);
    }

    [Fact]
    public void CharacteristicAdvance_DashScheme_PermitsNothing()
    {
        var career = Career("outlaw", CareerTier.Basic, scheme: []);
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.False(result.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", result.Refusal!.Code);
    }

    [Fact]
    public void SchemeOrdering_TenPercentCareerThenFivePercentCareer_LandsAtTenNeverFifteen()
    {
        var advances = new Dictionary<AdvanceKey, int>();
        var careerA = Career("career-a", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var careerB = Career("career-b", CareerTier.Basic, new() { [AdvanceKey.WS] = 5 });

        // Career A: two +5% purchases legally reach +10%.
        var state = new AdvancementState(advances, careerA, AmpleXp);
        var first = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(first.IsSuccess);
        advances[AdvanceKey.WS] = first.Value.UpdatedAdvanceTotal!.Value;

        state = new AdvancementState(advances, careerA, AmpleXp);
        var second = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(second.IsSuccess);
        advances[AdvanceKey.WS] = second.Value.UpdatedAdvanceTotal!.Value;
        Assert.Equal(10, advances[AdvanceKey.WS]);

        // Career B's ceiling (+5%) is already exhausted by the running total -- nothing offered.
        state = new AdvancementState(advances, careerB, AmpleXp);
        var underB = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.False(underB.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", underB.Refusal!.Code);
        Assert.Equal(10, advances[AdvanceKey.WS]);
    }

    [Fact]
    public void SchemeOrdering_Reversed_FivePercentCareerThenTenPercentCareer_AlsoLandsAtTenNeverFifteen()
    {
        var advances = new Dictionary<AdvanceKey, int>();
        var careerA = Career("career-a", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var careerB = Career("career-b", CareerTier.Basic, new() { [AdvanceKey.WS] = 5 });

        // Career B first: one +5% reaches its own ceiling.
        var state = new AdvancementState(advances, careerB, AmpleXp);
        var underB = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(underB.IsSuccess);
        advances[AdvanceKey.WS] = underB.Value.UpdatedAdvanceTotal!.Value;
        Assert.Equal(5, advances[AdvanceKey.WS]);

        // A second +5% under career B is refused: 5 + 5 > 5.
        state = new AdvancementState(advances, careerB, AmpleXp);
        var secondUnderB = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.False(secondUnderB.IsSuccess);

        // Entering career A offers one more +5%, landing at +10% -- never +15%.
        state = new AdvancementState(advances, careerA, AmpleXp);
        var underA = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(underA.IsSuccess);
        advances[AdvanceKey.WS] = underA.Value.UpdatedAdvanceTotal!.Value;
        Assert.Equal(10, advances[AdvanceKey.WS]);

        state = new AdvancementState(advances, careerA, AmpleXp);
        var beyondA = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.False(beyondA.IsSuccess);
    }

    [Fact]
    public void CharacteristicAdvance_ReenteringCareerAlreadyHeld_HeadroomDoesNotReset()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        // Already at that career's ceiling from a prior stint.
        var state = new AdvancementState(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.False(result.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_AtCap_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery("concealment", CurrentMastery: 20));

        Assert.False(result.IsSuccess);
        Assert.Equal("mastery-cap", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_BelowCap_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery("concealment", CurrentMastery: 10));

        Assert.True(result.IsSuccess);
        Assert.Equal(20, result.Value.UpdatedMastery);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void SkillPurchase_OfferedByCareer_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]);
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillPurchase("concealment", AlreadyKnown: false));

        Assert.True(result.IsSuccess);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void SkillPurchase_NotOfferedByCareer_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillPurchase("gossip", AlreadyKnown: false));

        Assert.False(result.IsSuccess);
        Assert.Equal("skill-not-offered", result.Refusal!.Code);
    }

    [Fact]
    public void TalentPurchase_OfferedByCareer_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredTalents: ["rover"]);
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.TalentPurchase("rover", AlreadyHeld: false));

        Assert.True(result.IsSuccess);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void TalentPurchase_AlreadyHeld_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredTalents: ["rover"]);
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.TalentPurchase("rover", AlreadyHeld: true));

        Assert.False(result.IsSuccess);
        Assert.Equal("talent-already-held", result.Refusal!.Code);
    }

    [Fact]
    public void SpecialTraining_TalentAlreadyHeld_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(
            state, new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Talent, "luck", AlreadyHeld: true));

        Assert.False(result.IsSuccess);
        Assert.Equal("talent-already-held", result.Refusal!.Code);
    }

    [Fact]
    public void CareerEntry_ViaCareerExit_SucceedsAt100Xp()
    {
        var outlaw = Career("outlaw", CareerTier.Basic, new(), exits: ["bounty-hunter"]);
        var target = Career("bounty-hunter", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), outlaw, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(target, TrappingsHeld: true));

        Assert.True(result.IsSuccess);
        Assert.Equal(100, result.Value.XpCost);
        Assert.False(result.Value.RequiresGmApproval);
    }

    [Fact]
    public void CareerEntry_BasicNonExit_SucceedsAt200Xp_FlaggedForGmApproval()
    {
        var outlaw = Career("outlaw", CareerTier.Basic, new());
        var target = Career("rat-catcher", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), outlaw, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(target, TrappingsHeld: true));

        Assert.True(result.IsSuccess);
        Assert.Equal(200, result.Value.XpCost);
        Assert.True(result.Value.RequiresGmApproval);
    }

    [Fact]
    public void CareerEntry_AdvancedNonExit_RefusesOutright_NeverFallsThroughTo200Xp()
    {
        var ratCatcher = Career("rat-catcher", CareerTier.Basic, new());
        var wizardLord = Career("wizard-lord", CareerTier.Advanced, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), ratCatcher, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(wizardLord, TrappingsHeld: true));

        Assert.False(result.IsSuccess);
        Assert.Equal("advanced-career-not-exit", result.Refusal!.Code);
    }

    [Fact]
    public void SpecialTraining_SkillTheCareerDoesNotOffer_SucceedsAt200Xp_Flagged()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(
            state, new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Skill, "heal-wounds"));

        Assert.True(result.IsSuccess);
        Assert.Equal(200, result.Value.XpCost);
        Assert.True(result.Value.IsSpecialTraining);
    }

    [Fact]
    public void CareerEntry_TrappingsAbsent_SucceedsFlagged_EntryStillProceeds()
    {
        var outlaw = Career("outlaw", CareerTier.Basic, new(), exits: ["bounty-hunter"]);
        var target = Career("bounty-hunter", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), outlaw, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(target, TrappingsHeld: false));

        Assert.True(result.IsSuccess);
        Assert.True(result.Value.TrappingsIncomplete);
    }

    [Fact]
    public void CareerEntry_SchemeIncomplete_ProceedsAnyway_AdviceOnlyNeverAPrecondition()
    {
        // The current career's WS scheme (+10%) is nowhere near bought out (advances has no WS
        // entry at all), yet career change still succeeds -- scheme completion is advice only.
        var outlaw = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 }, exits: ["bounty-hunter"]);
        var target = Career("bounty-hunter", CareerTier.Basic, new());
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), outlaw, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(target, TrappingsHeld: true));

        Assert.True(result.IsSuccess);
    }

    [Fact]
    public void ForbiddenAdvanceTarget_IPAndFP_AreCompileTimeImpossible()
    {
        // rules-engine.md §3c: IP and FP may never be bought with xp. AdvanceKey simply has no
        // such members, so `new AdvancePurchase.CharacteristicAdvance(AdvanceKey.IP)` does not
        // compile -- this test documents and pins that absence rather than exercising a refusal.
        var names = Enum.GetNames<AdvanceKey>();

        Assert.DoesNotContain("IP", names);
        Assert.DoesNotContain("FP", names);
    }

    [Fact]
    public void FreeAdvance_WithinScheme_SucceedsAtZeroXp()
    {
        var career = Career("agitator", CareerTier.Basic, new() { [AdvanceKey.WS] = 5 });
        var noXp = new XpState(Total: 0, Spent: 0);
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, noXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.WS, AlreadyUsed: false));

        Assert.True(result.IsSuccess);
        Assert.Equal(5, result.Value.UpdatedAdvanceTotal);
        Assert.Equal(0, result.Value.XpCost);
    }

    [Fact]
    public void FreeAdvance_SecondaryKey_StepIsOneNotFive()
    {
        var career = Career("agitator", CareerTier.Basic, new() { [AdvanceKey.W] = 2 });
        var noXp = new XpState(Total: 0, Spent: 0);
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, noXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.W, AlreadyUsed: false));

        Assert.True(result.IsSuccess);
        Assert.Equal(1, result.Value.UpdatedAdvanceTotal);
        Assert.Equal(0, result.Value.XpCost);
    }

    [Fact]
    public void FreeAdvance_ExceedsScheme_Refuses_SameMessageShapeAsPurchase()
    {
        var career = Career("agitator", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var state = new AdvancementState(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.WS, AlreadyUsed: false));

        Assert.False(result.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", result.Refusal!.Code);
        Assert.Contains("WS +10%", result.Refusal.Message);
    }

    [Fact]
    public void FreeAdvance_AlreadyUsed_Refuses()
    {
        var career = Career("agitator", CareerTier.Basic, new() { [AdvanceKey.WS] = 5 });
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.WS, AlreadyUsed: true));

        Assert.False(result.IsSuccess);
        Assert.Equal("free-advance-exhausted", result.Refusal!.Code);
    }

    [Fact]
    public void InsufficientXp_Refuses_NamingShortfall()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var poorXp = new XpState(Total: 50, Spent: 0);
        var state = new AdvancementState(new Dictionary<AdvanceKey, int>(), career, poorXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.False(result.IsSuccess);
        Assert.Equal("insufficient-xp", result.Refusal!.Code);
        Assert.Contains("50", result.Refusal.Message);
    }
}
