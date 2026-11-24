using WFRP.Rules.Advancement;
using Xunit;
using static WFRP.Rules.Tests.AdvancementTests;

namespace WFRP.Rules.Tests;

/// <summary>What is open in the current career, Finish career, undo and the creation lock
/// (advancement design goals 2, 5, 7, 11, 12, 14).</summary>
public class CareerProgressTests
{
    private static readonly Dictionary<AdvanceKey, int> None = [];

    private static IReadOnlyDictionary<string, IReadOnlyList<Pick>> NoPicks => new Dictionary<string, IReadOnlyList<Pick>>();

    [Fact]
    public void Of_CountsStepsAndGroups()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10, [AdvanceKey.A] = 1 }, offeredSkills: ["concealment", "dodge-blow"]);
        var state = State(None, career, facts: Facts(skills: [Known("concealment")]));

        var progress = Progress.Of(state);

        Assert.Equal(5, progress.Total);
        Assert.Equal(1, progress.Taken);
        Assert.False(progress.Completed);
    }

    [Fact]
    public void Of_MarksOptionStatuses()
    {
        var career = Career("thief", CareerTier.Basic, new(), skillGroups:
        [
            new SkillGroup(0, [new SkillRef("gossip", null)]),                                         // known before: mastery open
            new SkillGroup(1, [new SkillRef("concealment", null)]),                                    // bought this career
            new SkillGroup(2, [new SkillRef("charm", null), new SkillRef("haggle", null)]),             // charm known earlier, haggle closed
            new SkillGroup(3, [new SkillRef("perception", null)]),                                     // open
        ]);
        var state = State(None, career,
            facts: Facts(skills: [Known("gossip"), Known("concealment"), Known("charm", mastery: 20)]),
            purchases: [new LoggedPurchase(PurchaseKind.Skill, "concealment", null, 100)]);

        var groups = Progress.Of(state).Skills;

        Assert.Equal((ItemStatus.Open, PurchaseKind.Mastery), (groups[0].Options[0].Status, groups[0].Options[0].BuyKind));
        Assert.Equal((ItemStatus.TakenThisCareer, 0), (groups[1].Options[0].Status, groups[1].Options[0].UndoIndex!.Value));
        Assert.Equal(ItemStatus.TakenEarlier, groups[2].Options[0].Status);
        Assert.Equal(ItemStatus.Closed, groups[2].Options[1].Status);
        Assert.Equal((ItemStatus.Open, PurchaseKind.Skill), (groups[3].Options[0].Status, groups[3].Options[0].BuyKind));
        Assert.Equal("skill:2", groups[2].Key);
    }

    [Fact]
    public void Of_EverythingTaken_Completed()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 5 }, offeredSkills: ["concealment"], offeredTalents: ["rover"]);
        var state = State(new() { [AdvanceKey.WS] = 5 }, career, facts: Facts(skills: [Known("concealment")], talents: ["rover"]));

        var progress = Progress.Of(state);

        Assert.True(progress.Completed);
        Assert.Equal(progress.Total, progress.Taken);
        Assert.Equal(new FinishQuote(0, 0, 0, 0), progress.Finish);
    }

    [Fact]
    public void Of_CreatureCareer_NothingBuyable_Completed()
    {
        var brute = Career("brute", CareerTier.Advanced, new() { [AdvanceKey.S] = 10 }, offeredSkills: ["intimidate"], isCreature: true);

        var progress = Progress.Of(State(new() { [AdvanceKey.S] = 10 }, brute, facts: Facts(npc: true)));

        Assert.True(progress.Completed);
        Assert.All(progress.Characteristics, c => Assert.False(c.CanBuy));
        Assert.All(progress.Skills.SelectMany(g => g.Options), o => Assert.Null(o.BuyKind));
    }

    [Fact]
    public void Of_Unaffordable_FlagsAffordableFalse()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });

        var row = Progress.Of(State(None, career, new XpState(40, 0))).Characteristics.Single();

        Assert.True(row.CanBuy);
        Assert.False(row.Affordable);
        Assert.Equal(100, row.Cost);
    }

    [Fact]
    public void Of_ListsSpecialTrainingBoughtThisCareer()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new()), facts: Facts(talents: ["luck"]),
            purchases: [new LoggedPurchase(PurchaseKind.SpecialTrainingTalent, "luck", null, 200)]);

        var bought = Progress.Of(state).SpecialTraining.Single();

        Assert.Equal(new IndexedPurchase(0, new LoggedPurchase(PurchaseKind.SpecialTrainingTalent, "luck", null, 200)), bought);
    }

    [Fact]
    public void Finish_BuysAllOpenItems_InOneList()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10, [AdvanceKey.W] = 1 },
            offeredSkills: ["concealment"], offeredTalents: ["rover"]);
        var state = State(None, career);

        var result = AdvancementEngine.Finish(state, NoPicks);

        Assert.True(result.IsSuccess);
        Assert.Equal(5, result.Value.Count);
        Assert.Equal(500, result.Value.Sum(r => r.Outcome.XpCost));
        Assert.Equal(new FinishQuote(3, 1, 1, 500), Progress.Of(state).Finish);
    }

    [Fact]
    public void Finish_UsesPicksForAlternativesAndWildcards()
    {
        var career = Career("envoy", CareerTier.Basic, new(), skillGroups:
        [
            new SkillGroup(0, [new SkillRef("gossip", null), new SkillRef("charm", null)]),
            new SkillGroup(1, [new SkillRef("speak-language", "any two")]),
        ]);
        var picks = new Dictionary<string, IReadOnlyList<Pick>>
        {
            ["skill:0"] = [new Pick("charm", null)],
            ["skill:1"] = [new Pick("speak-language", "Eltharin"), new Pick("speak-language", "Khazalid")],
        };

        var result = AdvancementEngine.Finish(State(None, career), picks);

        Assert.True(result.IsSuccess);
        Assert.Equal(["charm", "speak-language (Eltharin)", "speak-language (Khazalid)"],
            result.Value.Select(r => ((AdvancePurchase.SkillPurchase)r.Purchase).Skill.ToString()));
    }

    [Fact]
    public void Finish_MissingPickForAlternatives_Refuses()
    {
        var career = Career("envoy", CareerTier.Basic, new(),
            skillGroups: [new SkillGroup(0, [new SkillRef("gossip", null), new SkillRef("charm", null)])]);

        var result = AdvancementEngine.Finish(State(None, career), NoPicks);

        Assert.Equal("finish-pick-missing", result.Refusal!.Code);
        Assert.Equal("skill:0", result.Refusal.Field);
    }

    [Fact]
    public void Finish_ShortOfXp_RefusesNamingShortfall()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 });

        var result = AdvancementEngine.Finish(State(None, career, new XpState(100, 0)), NoPicks);

        Assert.Equal("insufficient-xp", result.Refusal!.Code);
        Assert.Contains("100 more needed", result.Refusal.Message);
    }

    [Fact]
    public void Finish_NeverBuysMastery()
    {
        var career = Career("outlaw", CareerTier.Basic, new(), offeredSkills: ["gossip"]);

        var result = AdvancementEngine.Finish(State(None, career, facts: Facts(skills: [Known("gossip")])), NoPicks);

        Assert.True(result.IsSuccess);
        Assert.Empty(result.Value);
    }

    [Fact]
    public void Undo_SkillWithItsMasteryLoggedLater_Refuses()
    {
        var lore = new SkillRef("academic-knowledge", "Magic");
        var state = State(None, Career("journeyman-wizard", CareerTier.Advanced, new()),
            facts: Facts(skills: [new KnownSkill(lore, 10)], arcaneLoreSkills: [lore]),
            purchases: [new LoggedPurchase(PurchaseKind.Skill, lore.Slug, lore.Spec, 100), new LoggedPurchase(PurchaseKind.Mastery, lore.Slug, lore.Spec, 100)]);

        Assert.Equal("undo-mastery-first", AdvancementEngine.Undo(state, 0).Refusal!.Code);
        Assert.True(AdvancementEngine.Undo(state, 1).IsSuccess);
    }

    [Fact]
    public void Undo_IndexOutsideCurrentCareer_Refuses()
    {
        var state = State(None, Career("outlaw", CareerTier.Basic, new()),
            purchases: [new LoggedPurchase(PurchaseKind.Characteristic, "WS", null, 100)]);

        Assert.Equal("purchase-not-found", AdvancementEngine.Undo(state, 1).Refusal!.Code);
        Assert.Equal(new LoggedPurchase(PurchaseKind.Characteristic, "WS", null, 100), AdvancementEngine.Undo(state, 0).Value);
    }

    [Fact]
    public void After_AppliesPurchaseToState()
    {
        var career = Career("outlaw", CareerTier.Basic, new() { [AdvanceKey.WS] = 10 }, offeredSkills: ["concealment"]);
        var state = State(None, career);
        var purchase = new AdvancePurchase.SkillPurchase(new SkillRef("concealment", null));

        var after = AdvancementEngine.After(state, purchase, AdvancementEngine.Advance(state, purchase).Value);

        Assert.NotNull(after.Character.Known(new SkillRef("concealment", null)));
        Assert.Equal(100, after.Xp.Spent);
        Assert.Single(after.CurrentPurchases);
    }

    [Fact]
    public void CreationChoicesOpen_UnpickedFreeAdvance_True()
    {
        var starting = Career("outlaw", CareerTier.Basic, new());

        Assert.True(Progress.CreationChoicesOpen(starting, Facts(), freeAdvanceTaken: false, careerCount: 1));
    }

    [Fact]
    public void CreationChoicesOpen_UnresolvedTalentGroup_True()
    {
        var starting = Career("thug", CareerTier.Basic, new(), talentGroups: [new TalentGroup(0, ["coolheaded", "street-fighting"])]);

        Assert.True(Progress.CreationChoicesOpen(starting, Facts(), freeAdvanceTaken: true, careerCount: 1));
    }

    [Fact]
    public void CreationChoicesOpen_TrappingsIgnored_AllResolved_False()
    {
        var starting = Career("thug", CareerTier.Basic, new(), offeredSkills: ["intimidate"],
            talentGroups: [new TalentGroup(0, ["coolheaded", "street-fighting"])]);

        Assert.False(Progress.CreationChoicesOpen(
            starting, Facts(skills: [Known("intimidate")], talents: ["street-fighting"]), freeAdvanceTaken: true, careerCount: 1));
    }

    [Fact]
    public void CreationChoicesOpen_CreatureStartWithoutFreeAdvance_False()
    {
        var starting = Career("brute", CareerTier.Basic, new(), isCreature: true);

        Assert.False(Progress.CreationChoicesOpen(starting, Facts(), freeAdvanceTaken: false, careerCount: 1));
    }

    [Fact]
    public void CreationChoicesOpen_AfterCareerChange_False()
    {
        var starting = Career("thug", CareerTier.Basic, new(), talentGroups: [new TalentGroup(0, ["coolheaded", "street-fighting"])]);

        Assert.False(Progress.CreationChoicesOpen(starting, Facts(), freeAdvanceTaken: false, careerCount: 2));
    }

    [Fact]
    public void CreationLock_NoPurchasesOneCareer_Unlocked() => Assert.False(CreationLock.IsLocked(1, 0, 0, 0));

    [Fact]
    public void CreationLock_SecondCareer_Locks() => Assert.True(CreationLock.IsLocked(2, 0, 0, 0));

    [Fact]
    public void CreationLock_Note_EachCase()
    {
        Assert.Null(CreationLock.Note(1, 0, 0, 0, "Outlaw"));
        Assert.Equal("Creation steps are locked for good after a career change.", CreationLock.Note(2, 1, 100, 100, "Thief"));
        Assert.Equal("Creation steps are locked while purchases exist. Reset Outlaw to unlock.", CreationLock.Note(1, 1, 100, 100, "Outlaw"));
        Assert.Equal("Creation steps are locked: XP was spent before purchases were logged.", CreationLock.Note(1, 0, 100, 0, "Outlaw"));
    }

    [Fact]
    public void Progress_KnownSkillInALaterCareer_OpenMasteryCarriesTheMasteryItReaches()
    {
        var career = Career("thief", CareerTier.Basic, new(), offeredSkills: ["concealment"]);
        var state = State(None, career, facts: Facts(skills: [Known("concealment", mastery: 10)]));

        var option = Progress.Of(state).Skills.Single().Options.Single();

        Assert.Equal(PurchaseKind.Mastery, option.BuyKind);
        Assert.Equal(20, option.Mastery);
    }

    [Fact]
    public void CreationLock_LoggedPurchase_Locks() => Assert.True(CreationLock.IsLocked(1, 1, 0, 0));

    [Fact]
    public void CreationLock_PreV4PaidSpend_Locks() => Assert.True(CreationLock.IsLocked(1, 0, 100, 0));
    [Fact]
    public void Finish_TwoTalentGroupsSharingATalent_BuysItOnce()
    {
        var career = Career("outlaw", CareerTier.Basic, new(),
            talentGroups: [new TalentGroup(0, ["a", "b"]), new TalentGroup(1, ["a", "c"])]);
        IReadOnlyList<string> Bought(string second)
        {
            var picks = new Dictionary<string, IReadOnlyList<Pick>> { ["talent:0"] = [new Pick("a", null)], ["talent:1"] = [new Pick(second, null)] };
            var result = AdvancementEngine.Finish(State(None, career), picks);
            Assert.True(result.IsSuccess, result.Refusal?.Code);
            return [.. result.Value.Select(r => ((AdvancePurchase.TalentPurchase)r.Purchase).TalentSlug)];
        }

        // Buying a for group 0 satisfies group 1 too: its pick is never bought (today: talent-group-taken).
        Assert.Equal(["a"], Bought("c"));
        Assert.Equal(["a"], Bought("a"));
    }

    [Fact]
    public void Finish_PickNotInGroup_Refused()
    {
        var career = Career("envoy", CareerTier.Basic, new(), skillGroups:
        [
            new SkillGroup(0, [new SkillRef("gossip", null), new SkillRef("haggle", null)]),
            new SkillGroup(1, [new SkillRef("charm", null), new SkillRef("dodge-blow", null)]),
        ]);
        var skillPick = new Dictionary<string, IReadOnlyList<Pick>> { ["skill:0"] = [new Pick("charm", null)], ["skill:1"] = [new Pick("dodge-blow", null)] };

        var skill = AdvancementEngine.Finish(State(None, career), skillPick);

        Assert.Equal("finish-pick-invalid", skill.Refusal!.Code);
        Assert.Equal("skill:0", skill.Refusal.Field);

        var talents = Career("thug", CareerTier.Basic, new(), talentGroups: [new TalentGroup(0, ["a", "b"]), new TalentGroup(1, ["c", "d"])]);
        var talentPick = new Dictionary<string, IReadOnlyList<Pick>> { ["talent:0"] = [new Pick("c", null)], ["talent:1"] = [new Pick("d", null)] };

        var talent = AdvancementEngine.Finish(State(None, talents), talentPick);

        Assert.Equal("finish-pick-invalid", talent.Refusal!.Code);
        Assert.Equal("talent:0", talent.Refusal.Field);
    }

    [Fact]
    public void Finish_ArcaneLoreSkillAsGroupPick_Refused()
    {
        var command = new SkillRef("command", null);
        var career = Career("journeyman-wizard", CareerTier.Advanced, new(),
            skillGroups: [new SkillGroup(0, [new SkillRef("gossip", null), new SkillRef("haggle", null)])]);
        var picks = new Dictionary<string, IReadOnlyList<Pick>> { ["skill:0"] = [new Pick("command", null)] };

        var result = AdvancementEngine.Finish(State(None, career, facts: Facts(arcaneLoreSkills: [command])), picks);

        Assert.Equal("finish-pick-invalid", result.Refusal!.Code);
    }

    [Fact]
    public void Progress_ArcaneLore_AddsAGroupPerLoreSkill()
    {
        var command = new SkillRef("command", null);
        var state = State(None, Career("journeyman-wizard", CareerTier.Advanced, new(), offeredSkills: ["gossip"]),
            facts: Facts(arcaneLoreSkills: [command]));

        var group = Assert.Single(Progress.Of(state).Skills, g => g.Key == "skill:arcane:0");

        Assert.Equal(0, group.Needed);
        var option = Assert.Single(group.Options);
        Assert.Equal(command, option.Skill);
        Assert.Equal(ItemStatus.Open, option.Status);
        Assert.Equal(PurchaseKind.Skill, option.BuyKind);
    }

    [Fact]
    public void Progress_ArcaneLore_UndoIndexIsLatest()
    {
        var command = new SkillRef("command", null);
        var state = State(None, Career("journeyman-wizard", CareerTier.Advanced, new()),
            facts: Facts(skills: [new KnownSkill(command, 10)], arcaneLoreSkills: [command]),
            purchases: [new LoggedPurchase(PurchaseKind.Skill, "command", null, 100), new LoggedPurchase(PurchaseKind.Mastery, "command", null, 100)]);

        var option = Assert.Single(Assert.Single(Progress.Of(state).Skills, g => g.Key == "skill:arcane:0").Options);

        Assert.Equal(ItemStatus.TakenThisCareer, option.Status);
        Assert.Equal(1, option.UndoIndex);
    }

    [Fact]
    public void Progress_ArcaneLore_SkipsSkillsTheCareerOffers()
    {
        var state = State(None, Career("journeyman-wizard", CareerTier.Advanced, new(), offeredSkills: ["command"]),
            facts: Facts(arcaneLoreSkills: [new SkillRef("command", null)]));

        Assert.DoesNotContain(Progress.Of(state).Skills, g => g.Key.StartsWith("skill:arcane", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData(new[] { "history", "magic" }, true)] // the wildcard group is full: only the arcane chip can buy it
    [InlineData(new[] { "history" }, false)]         // the wildcard group is open: its "any" option takes the spec
    public void Progress_ArcaneLore_SatisfiedWildcardGroupStillGetsAChip(string[] known, bool chip)
    {
        var career = Career("journeyman-wizard", CareerTier.Advanced, new(),
            skillGroups: [new SkillGroup(0, [new SkillRef("academic-knowledge", "any two")])]);
        var astronomy = new SkillRef("academic-knowledge", "astronomy");
        var state = State(None, career, facts: Facts(
            skills: [.. known.Select(s => Known("academic-knowledge", s))], arcaneLoreSkills: [astronomy]));

        var arcane = Progress.Of(state).Skills.Where(g => g.Key.StartsWith("skill:arcane", StringComparison.Ordinal)).ToList();

        if (chip)
        {
            var option = Assert.Single(Assert.Single(arcane).Options);
            Assert.Equal(ItemStatus.Open, option.Status);
        }
        else
        {
            Assert.Empty(arcane);
        }
    }
}
