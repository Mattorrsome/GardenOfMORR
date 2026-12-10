using WFRP.Rules.Advancement;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Covers every row of story 15's I/O & Edge-Case Matrix (`rules-engine.md` §3),
/// including the worked scheme-ordering example in both orders.</summary>
public class AdvancementTests
{
    [Fact] public void BoxesTaken_Main_10pts_Is2() => Assert.Equal(2, AdvanceKeys.BoxesTaken(AdvanceKey.WS, 10));
    [Fact] public void BoxesTaken_Secondary_2pts_Is2() => Assert.Equal(2, AdvanceKeys.BoxesTaken(AdvanceKey.W, 2));

    private static readonly XpState AmpleXp = new(Total: 1000, Spent: 0);

    internal static CareerSummary Career(
        string slug,
        CareerTier tier,
        Dictionary<AdvanceKey, int> scheme,
        string[]? exits = null,
        string[]? offeredSkills = null,
        string[]? offeredTalents = null,
        SkillGroup[]? skillGroups = null,
        TalentGroup[]? talentGroups = null,
        string[]? races = null,
        bool requiresInsanity = false,
        bool isCreature = false,
        bool vampireOnly = false) =>
        new(slug, slug, tier, (exits ?? []).ToHashSet(), new CareerScheme(scheme),
            skillGroups ?? [.. (offeredSkills ?? []).Select((s, i) => new SkillGroup(i, [new SkillRef(s, null)]))],
            talentGroups ?? [.. (offeredTalents ?? []).Select((t, i) => new TalentGroup(i, [t]))],
            races?.ToHashSet(), requiresInsanity, isCreature, vampireOnly);

    internal static CharacterFacts Facts(
        string race = "human", bool npc = false, bool vampire = false, bool insanity = false,
        KnownSkill[]? skills = null, string[]? talents = null, SkillRef[]? arcaneLoreSkills = null) =>
        new(race, npc, vampire, insanity, skills ?? [], (talents ?? []).ToHashSet(), (arcaneLoreSkills ?? []).ToHashSet());

    internal static AdvancementState State(
        Dictionary<AdvanceKey, int> advances, CareerSummary career, XpState? xp = null,
        CharacterFacts? facts = null, LoggedPurchase[]? purchases = null, bool starting = false) =>
        new(advances, career, xp ?? AmpleXp, facts ?? Facts(), purchases ?? [], starting);

    internal static KnownSkill Known(string slug, string? spec = null, int mastery = 0) => new(new SkillRef(slug, spec), mastery);

    [Fact]
    public void CharacteristicAdvance_WithinScheme_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var state = State(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 5 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.True(result.IsSuccess);
        Assert.Equal(10, result.Value.UpdatedAdvanceTotal);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void CharacteristicAdvance_ExceedsScheme_RefusesNamingCeiling()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var state = State(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.False(result.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", result.Refusal!.Code);
        Assert.Contains("WS +10%", result.Refusal.Message);
    }

    [Fact]
    public void CharacteristicAdvance_DashScheme_PermitsNothing()
    {
        var career = Career("outlaw", CareerTier.Basic, scheme: []);
        var state = State(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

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
        var state = State(advances, careerA, AmpleXp);
        var first = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(first.IsSuccess);
        advances[AdvanceKey.WS] = first.Value.UpdatedAdvanceTotal!.Value;

        state = State(advances, careerA, AmpleXp);
        var second = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(second.IsSuccess);
        advances[AdvanceKey.WS] = second.Value.UpdatedAdvanceTotal!.Value;
        Assert.Equal(10, advances[AdvanceKey.WS]);

        // Career B's ceiling (+5%) is already exhausted by the running total -- nothing offered.
        state = State(advances, careerB, AmpleXp);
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
        var state = State(advances, careerB, AmpleXp);
        var underB = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(underB.IsSuccess);
        advances[AdvanceKey.WS] = underB.Value.UpdatedAdvanceTotal!.Value;
        Assert.Equal(5, advances[AdvanceKey.WS]);

        // A second +5% under career B is refused: 5 + 5 > 5.
        state = State(advances, careerB, AmpleXp);
        var secondUnderB = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.False(secondUnderB.IsSuccess);

        // Entering career A offers one more +5%, landing at +10% -- never +15%.
        state = State(advances, careerA, AmpleXp);
        var underA = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.True(underA.IsSuccess);
        advances[AdvanceKey.WS] = underA.Value.UpdatedAdvanceTotal!.Value;
        Assert.Equal(10, advances[AdvanceKey.WS]);

        state = State(advances, careerA, AmpleXp);
        var beyondA = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));
        Assert.False(beyondA.IsSuccess);
    }

    [Fact]
    public void CharacteristicAdvance_ReenteringCareerAlreadyHeld_HeadroomDoesNotReset()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        // Already at that career's ceiling from a prior stint.
        var state = State(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.False(result.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_AtCap_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]);
        var state = State(new Dictionary<AdvanceKey, int>(), career, facts: Facts(skills: [Known("concealment", mastery: 20)]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(new SkillRef("concealment", null)));

        Assert.False(result.IsSuccess);
        Assert.Equal("mastery-cap", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_BelowCap_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]);
        var state = State(new Dictionary<AdvanceKey, int>(), career, facts: Facts(skills: [Known("concealment", mastery: 10)]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(new SkillRef("concealment", null)));

        Assert.True(result.IsSuccess);
        Assert.Equal(20, result.Value.UpdatedMastery);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void SkillPurchase_OfferedByCareer_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]);
        var state = State(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillPurchase(new SkillRef("concealment", null)));

        Assert.True(result.IsSuccess);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void SkillPurchase_NotOfferedByCareer_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = State(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillPurchase(new SkillRef("gossip", null)));

        Assert.False(result.IsSuccess);
        Assert.Equal("skill-not-offered", result.Refusal!.Code);
    }

    [Fact]
    public void TalentPurchase_OfferedByCareer_Succeeds()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredTalents: ["rover"]);
        var state = State(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.TalentPurchase("rover"));

        Assert.True(result.IsSuccess);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void TalentPurchase_AlreadyHeld_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredTalents: ["rover"]);
        var state = State(new Dictionary<AdvanceKey, int>(), career, facts: Facts(talents: ["rover"]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.TalentPurchase("rover"));

        Assert.False(result.IsSuccess);
        Assert.Equal("talent-already-held", result.Refusal!.Code);
    }

    [Fact]
    public void SpecialTraining_TalentAlreadyHeld_Refuses()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = State(new Dictionary<AdvanceKey, int>(), career, facts: Facts(talents: ["luck"]));

        var result = AdvancementEngine.Advance(
            state, new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Talent, "luck"));

        Assert.False(result.IsSuccess);
        Assert.Equal("talent-already-held", result.Refusal!.Code);
    }

    [Fact]
    public void CareerEntry_ViaCareerExit_SucceedsAt100Xp()
    {
        var outlaw = Career("outlaw", CareerTier.Basic, new(), exits: ["bounty-hunter"]);
        var target = Career("bounty-hunter", CareerTier.Basic, new());
        var state = State(new Dictionary<AdvanceKey, int>(), outlaw, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(target));

        Assert.True(result.IsSuccess);
        Assert.Equal(100, result.Value.XpCost);
        Assert.False(result.Value.RequiresGmApproval);
    }

    [Fact]
    public void CareerEntry_BasicNonExit_SucceedsAt200Xp_FlaggedForGmApproval()
    {
        var outlaw = Career("outlaw", CareerTier.Basic, new());
        var target = Career("rat-catcher", CareerTier.Basic, new());
        var state = State(new Dictionary<AdvanceKey, int>(), outlaw, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(target));

        Assert.True(result.IsSuccess);
        Assert.Equal(200, result.Value.XpCost);
        Assert.True(result.Value.RequiresGmApproval);
    }

    [Fact]
    public void CareerEntry_AdvancedNonExit_RefusesOutright_NeverFallsThroughTo200Xp()
    {
        var ratCatcher = Career("rat-catcher", CareerTier.Basic, new());
        var wizardLord = Career("wizard-lord", CareerTier.Advanced, new());
        var state = State(new Dictionary<AdvanceKey, int>(), ratCatcher, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(wizardLord));

        Assert.False(result.IsSuccess);
        Assert.Equal("advanced-career-not-exit", result.Refusal!.Code);
    }

    [Fact]
    public void SpecialTraining_SkillTheCareerDoesNotOffer_SucceedsAt200Xp_Flagged()
    {
        var career = Career("outlaw", CareerTier.Basic, new());
        var state = State(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(
            state, new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Skill, "heal-wounds"));

        Assert.True(result.IsSuccess);
        Assert.Equal(200, result.Value.XpCost);
        Assert.True(result.Value.IsSpecialTraining);
    }

    [Fact]
    public void CareerEntry_SchemeIncomplete_ProceedsAnyway_AdviceOnlyNeverAPrecondition()
    {
        // The current career's WS scheme (+10%) is nowhere near bought out (advances has no WS
        // entry at all), yet career change still succeeds -- scheme completion is advice only.
        var outlaw = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 }, exits: ["bounty-hunter"]);
        var target = Career("bounty-hunter", CareerTier.Basic, new());
        var state = State(new Dictionary<AdvanceKey, int>(), outlaw, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(target));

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
        var state = State(new Dictionary<AdvanceKey, int>(), career, noXp);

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
        var state = State(new Dictionary<AdvanceKey, int>(), career, noXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.W, AlreadyUsed: false));

        Assert.True(result.IsSuccess);
        Assert.Equal(1, result.Value.UpdatedAdvanceTotal);
        Assert.Equal(0, result.Value.XpCost);
    }

    [Fact]
    public void FreeAdvance_ExceedsScheme_Refuses_SameMessageShapeAsPurchase()
    {
        var career = Career("agitator", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var state = State(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10 }, career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.WS, AlreadyUsed: false));

        Assert.False(result.IsSuccess);
        Assert.Equal("advance-exceeds-scheme", result.Refusal!.Code);
        Assert.Contains("WS +10%", result.Refusal.Message);
    }

    [Fact]
    public void FreeAdvance_AlreadyUsed_Refuses()
    {
        var career = Career("agitator", CareerTier.Basic, new() { [AdvanceKey.WS] = 5 });
        var state = State(new Dictionary<AdvanceKey, int>(), career, AmpleXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.WS, AlreadyUsed: true));

        Assert.False(result.IsSuccess);
        Assert.Equal("free-advance-exhausted", result.Refusal!.Code);
    }

    [Fact]
    public void InsufficientXp_Refuses_NamingShortfall()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });
        var poorXp = new XpState(Total: 50, Spent: 0);
        var state = State(new Dictionary<AdvanceKey, int>(), career, poorXp);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.False(result.IsSuccess);
        Assert.Equal("insufficient-xp", result.Refusal!.Code);
        Assert.Contains("50", result.Refusal.Message);
    }

    private static readonly Dictionary<AdvanceKey, int> None = [];

    [Fact]
    public void SkillPurchase_GroupAlreadySatisfied_RefusesGroupTaken()
    {
        var career = Career("scribe", CareerTier.Basic, new(),
            skillGroups: [new SkillGroup(0, [new SkillRef("academic-knowledge", "History"), new SkillRef("gossip", null)])]);
        var state = State(None, career, facts: Facts(skills: [Known("gossip")]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillPurchase(new SkillRef("academic-knowledge", "History")));

        Assert.Equal("skill-group-taken", result.Refusal!.Code);
    }

    [Fact]
    public void SkillPurchase_WildcardSpec_Succeeds_AndLogsSpec()
    {
        var career = Career("envoy", CareerTier.Basic, new(),
            skillGroups: [new SkillGroup(0, [new SkillRef("speak-language", "any two")])]);

        var result = AdvancementEngine.Advance(State(None, career), new AdvancePurchase.SkillPurchase(new SkillRef("speak-language", "Eltharin")));

        Assert.True(result.IsSuccess);
        Assert.Equal(new LoggedPurchase(PurchaseKind.Skill, "speak-language", "Eltharin", 100), result.Value.Logged);
    }

    [Fact]
    public void SkillPurchase_WildcardWithoutSpec_RefusesMissingSpec()
    {
        var career = Career("envoy", CareerTier.Basic, new(),
            skillGroups: [new SkillGroup(0, [new SkillRef("speak-language", "any two")])]);

        var result = AdvancementEngine.Advance(State(None, career), new AdvancePurchase.SkillPurchase(new SkillRef("speak-language", null)));

        Assert.Equal("missing_spec", result.Refusal!.Code);
    }

    [Fact]
    public void SkillPurchase_SpecMatchesCaseInsensitively()
    {
        var career = Career("envoy", CareerTier.Basic, new(),
            skillGroups: [new SkillGroup(0, [new SkillRef("speak-language", "any two")])]);
        var state = State(None, career, facts: Facts(skills: [Known("speak-language", "Reikspiel")]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillPurchase(new SkillRef("speak-language", "reikspiel")));

        Assert.Equal("skill-already-known", result.Refusal!.Code);
    }

    [Fact]
    public void SkillPurchase_ArcaneLoreSkill_OutsideCareer_Succeeds()
    {
        var command = new SkillRef("command", null);
        var state = State(None, Career("journeyman-wizard", CareerTier.Advanced, new()), facts: Facts(arcaneLoreSkills: [command]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillPurchase(command));

        Assert.True(result.IsSuccess);
        Assert.Equal(100, result.Value.XpCost);
    }

    [Fact]
    public void SkillMastery_StartingCareer_Refuses()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]),
            facts: Facts(skills: [Known("concealment")]), starting: true);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(new SkillRef("concealment", null)));

        Assert.Equal("mastery-not-offered", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_CareerDoesNotOfferSkill_Refuses()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new()), facts: Facts(skills: [Known("concealment")]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(new SkillRef("concealment", null)));

        Assert.Equal("mastery-not-offered", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_LearnedInThisCareer_Refuses()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]),
            facts: Facts(skills: [Known("concealment")]),
            purchases: [new LoggedPurchase(PurchaseKind.Skill, "concealment", null, 100)]);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(new SkillRef("concealment", null)));

        Assert.Equal("mastery-not-offered", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_SecondStepSameCareer_Refuses()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]),
            facts: Facts(skills: [Known("concealment", mastery: 10)]),
            purchases: [new LoggedPurchase(PurchaseKind.Mastery, "concealment", null, 100)]);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(new SkillRef("concealment", null)));

        Assert.Equal("mastery-once-per-career", result.Refusal!.Code);
    }

    [Fact]
    public void SkillMastery_LaterCareerOffersKnownSkill_Succeeds_Plus10()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["concealment"]),
            facts: Facts(skills: [Known("concealment")]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(new SkillRef("concealment", null)));

        Assert.True(result.IsSuccess);
        Assert.Equal(10, result.Value.UpdatedMastery);
        Assert.Equal(new LoggedPurchase(PurchaseKind.Mastery, "concealment", null, 100), result.Value.Logged);
    }

    [Fact]
    public void SkillMastery_ArcaneLoreSkill_TwiceInOneCareer_Succeeds()
    {
        var command = new SkillRef("command", null);
        var state = State(None, Career("journeyman-wizard", CareerTier.Advanced, new()),
            facts: Facts(skills: [new KnownSkill(command, 10)], arcaneLoreSkills: [command]),
            purchases: [new LoggedPurchase(PurchaseKind.Mastery, "command", null, 100)], starting: true);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.SkillMastery(command));

        Assert.True(result.IsSuccess);
        Assert.Equal(20, result.Value.UpdatedMastery);
    }

    [Fact]
    public void TalentPurchase_GroupAlreadySatisfied_RefusesGroupTaken()
    {
        var career = Career("thug", CareerTier.Basic, new(), talentGroups: [new TalentGroup(0, ["coolheaded", "street-fighting"])]);
        var state = State(None, career, facts: Facts(talents: ["coolheaded"]));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.TalentPurchase("street-fighting"));

        Assert.Equal("talent-group-taken", result.Refusal!.Code);
    }

    [Fact]
    public void CareerEntry_WrongRace_Refuses()
    {
        var slayer = Career("troll-slayer", CareerTier.Basic, new(), races: ["dwarf"]);
        var current = Career("outlaw", CareerTier.Basic, new(), exits: ["troll-slayer"]);

        var dwarf = AdvancementEngine.Advance(State(None, current, facts: Facts(race: "dwarf")), new AdvancePurchase.CareerEntry(slayer));
        var human = AdvancementEngine.Advance(State(None, current, facts: Facts(race: "human")), new AdvancePurchase.CareerEntry(slayer));

        Assert.True(dwarf.IsSuccess);
        Assert.Equal("career-race-restricted", human.Refusal!.Code);
        Assert.Contains("Dwarf", human.Refusal.Message);
    }

    [Fact]
    public void CareerEntry_RequiresInsanity_NoneHeld_Refuses()
    {
        var flagellant = Career("flagellant", CareerTier.Basic, new(), requiresInsanity: true);

        var result = AdvancementEngine.Advance(State(None, Career("outlaw", CareerTier.Basic, new())), new AdvancePurchase.CareerEntry(flagellant));

        Assert.Equal("career-needs-insanity", result.Refusal!.Code);
    }

    [Fact]
    public void CareerEntry_CreatureCareer_ByPc_Refuses()
    {
        var thrall = Career("thrall", CareerTier.Basic, new(), isCreature: true);

        var result = AdvancementEngine.Advance(State(None, Career("outlaw", CareerTier.Basic, new())), new AdvancePurchase.CareerEntry(thrall));

        Assert.Equal("creature-career-not-for-pc", result.Refusal!.Code);
    }

    [Fact]
    public void CareerEntry_VampireOnlyCreatureCareer_NonVampireNpc_Refuses()
    {
        var count = Career("vampire-count", CareerTier.Basic, new(), isCreature: true, vampireOnly: true);

        var result = AdvancementEngine.Advance(
            State(None, Career("outlaw", CareerTier.Basic, new()), facts: Facts(npc: true)), new AdvancePurchase.CareerEntry(count));

        Assert.Equal("career-vampire-only", result.Refusal!.Code);
    }

    [Fact]
    public void CareerEntry_CreatureCareer_ByNpc_SucceedsFree()
    {
        var brute = Career("brute", CareerTier.Advanced, new(), isCreature: true);

        var result = AdvancementEngine.Advance(
            State(None, Career("outlaw", CareerTier.Basic, new()), facts: Facts(npc: true)), new AdvancePurchase.CareerEntry(brute));

        Assert.True(result.IsSuccess);
        Assert.Equal(0, result.Value.XpCost);
        Assert.Null(result.Value.Logged);
    }

    [Fact]
    public void Npc_PurchasesCostNothing_EvenWithZeroXp()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 }), new XpState(0, 0), Facts(npc: true));

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CharacteristicAdvance(AdvanceKey.WS));

        Assert.True(result.IsSuccess);
        Assert.Equal(0, result.Value.XpCost);
        Assert.Equal(new LoggedPurchase(PurchaseKind.Characteristic, "WS", null, 0), result.Value.Logged);
    }
    [Fact]
    public void EnterCareer_CurrentCareer_Refused()
    {
        var outlaw = Career("outlaw", CareerTier.Basic, new(), exits: ["outlaw"]);
        var state = State(None, outlaw);

        var result = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(outlaw));

        Assert.Equal("career-already-current", result.Refusal!.Code);
        Assert.Equal("targetCareerSlug", result.Refusal.Field);
    }
}
