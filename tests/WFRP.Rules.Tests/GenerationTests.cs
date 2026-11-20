using WFRP.Rules.Advancement;
using WFRP.Rules.Derived;
using WFRP.Rules.Dice;
using WFRP.Rules.Generation;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Covers story 16's full I/O & Edge-Case Matrix. Table 2-1 through 2-5 values are
/// literal fixtures taken from `Character Rules Summary.md:71-161` (same pattern
/// `AdvancementTests.cs` uses for `CareerScheme`), not ingested content.</summary>
public class GenerationTests
{
    /// <summary>Returns a fixed sequence of rolls regardless of <c>sides</c> -- lets a test
    /// dictate every die outcome across a whole generation pipeline, in call order.</summary>
    private sealed class QueueDieSource(IEnumerable<int> rolls) : IDieSource
    {
        private readonly Queue<int> _rolls = new(rolls);

        public int Roll(int sides) => _rolls.Count > 0
            ? _rolls.Dequeue()
            : throw new InvalidOperationException("QueueDieSource exhausted.");
    }

    // Table 2-2: Starting Wounds -- Human column, verbatim.
    private static readonly RandomTableEntry[] HumanWounds =
    [
        new(1, 3, "10"), new(4, 6, "11"), new(7, 9, "12"), new(10, 10, "13"),
    ];

    // Table 2-3: Starting Fate Points -- Human column, verbatim.
    private static readonly RandomTableEntry[] HumanFate =
    [
        new(1, 4, "2"), new(5, 7, "3"), new(8, 10, "3"),
    ];

    // Table 2-4: Random Talents -- Human column, verbatim subset.
    private static readonly RandomTableEntry[] HumanTalents =
    [
        new(1, 4, "Acute Hearing"), new(5, 9, "Ambidextrous"),
        new(45, 49, "Night Vision"), new(96, 100, "Warrior Born"),
    ];

    // Table 2-5: Starting Career -- Human column, verbatim subset.
    private static readonly RandomTableEntry[] HumanCareers =
    [
        new(1, 2, "agitator"), new(3, 4, "apprentice-wizard"), new(5, 5, "bailiff"),
        new(6, 6, "barber-surgeon"), new(7, 8, "boatman"), new(9, 10, "bodyguard"),
    ];

    // Table 2-1: Characteristic Generation -- Human column is 20 for every Main Profile
    // characteristic; Movement 4.
    private static RaceCharacteristicsProfile HumanProfile() => new(
        new Dictionary<Characteristic, int>
        {
            [Characteristic.WS] = 20, [Characteristic.BS] = 20, [Characteristic.S] = 20,
            [Characteristic.T] = 20, [Characteristic.Ag] = 20, [Characteristic.Int] = 20,
            [Characteristic.WP] = 20, [Characteristic.Fel] = 20,
        },
        Movement: 4);

    [Fact]
    public void RollWithinRange_ResolvesMatchingEntry()
    {
        var result = RandomTableRoll.Resolve(HumanWounds, roll: 5);

        Assert.Equal("11", result);
    }

    [Fact]
    public void RollInGap_Throws()
    {
        RandomTableEntry[] entries = [new(1, 3, "x"), new(7, 9, "y")]; // gap 4-6

        Assert.Throws<InvalidOperationException>(() => RandomTableRoll.Resolve(entries, roll: 5));
    }

    [Fact]
    public void CharacteristicRoll_RaceBaseTwenty_TwoD10RollOfSeven_ValueIsTwentySeven()
    {
        var dieSource = new QueueDieSource([4, 3]); // 2d10 = 7
        var profile = new RaceCharacteristicsProfile(
            new Dictionary<Characteristic, int> { [Characteristic.WS] = 20 }, Movement: 4);

        var result = CharacteristicGeneration.RollMainProfile(profile, dieSource);

        Assert.Equal(7, result[Characteristic.WS].Roll);
        Assert.Equal(27, result[Characteristic.WS].Value);
    }

    [Fact]
    public void FixedRaceInvariantFacts_AreAlwaysOneZeroZero()
    {
        Assert.Equal(1, CharacteristicGeneration.Attacks);
        Assert.Equal(0, CharacteristicGeneration.Magic);
        Assert.Equal(0, CharacteristicGeneration.InsanityPoints);
    }

    [Fact]
    public void WoundsRoll_ResolvesPrintedValueForRaceAndRange()
    {
        var result = RandomTableRoll.Resolve(HumanWounds, roll: 8);

        Assert.Equal("12", result);
    }

    [Fact]
    public void FateRoll_ResolvesPrintedValueForRaceAndRange()
    {
        var result = RandomTableRoll.Resolve(HumanFate, roll: 9);

        Assert.Equal("3", result);
    }

    [Fact]
    public void RandomTalents_Human_CountIsTwo_TwoIndependentRollsDuplicatesAllowed()
    {
        Assert.Equal(2, RaceFacts.RandomTalentCount(Race.Human));

        var dieSource = new QueueDieSource([3, 3]); // same roll twice
        var first = RandomTableRoll.Resolve(HumanTalents, dieSource.Roll(100));
        var second = RandomTableRoll.Resolve(HumanTalents, dieSource.Roll(100));

        Assert.Equal("Acute Hearing", first);
        Assert.Equal("Acute Hearing", second); // duplicate is a legal outcome, no reroll
    }

    [Theory]
    [InlineData(Race.Dwarf)]
    [InlineData(Race.WoodElf)]
    public void RandomTalents_DwarfOrWoodElf_CountIsZero_NoRollsMade(Race race)
    {
        Assert.Equal(0, RaceFacts.RandomTalentCount(race));
        // A count of 0 means the caller's roll loop never executes -- nothing further to assert.
    }

    [Fact]
    public void StartingCareer_RollTwice_BothResolved_CallerPicksOne()
    {
        var dieSource = new QueueDieSource([1, 9]);

        var first = RandomTableRoll.Resolve(HumanCareers, dieSource.Roll(100));
        var second = RandomTableRoll.Resolve(HumanCareers, dieSource.Roll(100));

        Assert.Equal("agitator", first);
        Assert.Equal("bodyguard", second);
    }

    [Fact]
    public void ChoiceGroup_ExplicitSelection_WinsNoRollMade()
    {
        ChoiceGroup[] groups = [new(0, ["gossip", "academic-knowledge-history"])];
        var dieSource = new QueueDieSource([]); // would throw if consulted

        var result = ChoiceGroupResolution.Resolve(
            groups, explicitSelections: new Dictionary<int, string> { [0] = "gossip" }, randomiseWith: dieSource);

        Assert.Equal("gossip", result[0]);
    }

    [Fact]
    public void ChoiceGroup_Randomised_PicksUniformlyByRoll()
    {
        ChoiceGroup[] groups = [new(0, ["gossip", "academic-knowledge-history"])];
        var dieSource = new QueueDieSource([2]);

        var result = ChoiceGroupResolution.Resolve(groups, explicitSelections: null, randomiseWith: dieSource);

        Assert.Equal("academic-knowledge-history", result[0]);
    }

    [Fact]
    public void ChoiceGroup_NeitherSuppliedNorSingleAlternative_StaysUnresolved()
    {
        ChoiceGroup[] groups = [new(0, ["gossip", "academic-knowledge-history"])];

        var result = ChoiceGroupResolution.Resolve(groups, explicitSelections: null, randomiseWith: null);

        Assert.Null(result[0]);
    }

    [Fact]
    public void ChoiceGroup_EmptyAlternatives_Throws()
    {
        ChoiceGroup[] groups = [new(0, [])];

        Assert.Throws<InvalidOperationException>(
            () => ChoiceGroupResolution.Resolve(groups, explicitSelections: null, randomiseWith: null));
    }

    [Fact]
    public void ChoiceGroup_ExplicitSelectionNotAnAlternative_FallsThroughToUnresolved()
    {
        ChoiceGroup[] groups = [new(0, ["gossip", "academic-knowledge-history"])];

        var result = ChoiceGroupResolution.Resolve(
            groups, explicitSelections: new Dictionary<int, string> { [0] = "stale-slug" }, randomiseWith: null);

        Assert.Null(result[0]);
    }

    [Fact]
    public void ChoiceGroup_SingleAlternative_ResolvesRegardlessOfSelectionOrDieSource()
    {
        ChoiceGroup[] groups = [new(0, ["concealment"])];

        var result = ChoiceGroupResolution.Resolve(groups, explicitSelections: null, randomiseWith: null);

        Assert.Equal("concealment", result[0]);
    }

    [Fact]
    public void NpcAdvanceSpend_PartialBudget_FillsInEnumOrderUntilExhausted()
    {
        var scheme = new CareerScheme(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10, [AdvanceKey.BS] = 5 });

        var result = NpcAdvanceSpending.Spend(scheme, targetAdvanceCount: 2);

        Assert.Equal(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10 }, result);
    }

    [Fact]
    public void NpcAdvanceSpend_BudgetExceedsScheme_EveryCeilingReached_RemainderUnspent()
    {
        var scheme = new CareerScheme(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10, [AdvanceKey.BS] = 5 });

        var result = NpcAdvanceSpending.Spend(scheme, targetAdvanceCount: 10);

        Assert.Equal(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 10, [AdvanceKey.BS] = 5 }, result);
    }

    [Fact]
    public void RandomiseAll_NineStepsComposed_ProducesALegalCharacter()
    {
        // Sequence, in call order: 8 x 2d10 (Main Profile, each rolling a 5 then a 3 -> total
        // 8, so every characteristic is Shallya's-Mercy-eligible), 1d10 wounds, 1d10 fate,
        // 2 x d100 talents, 1 x d100 starting career, 1 roll for the one multi-alternative
        // choice group.
        var dieSource = new QueueDieSource(
        [
            5, 3, 5, 3, 5, 3, 5, 3, 5, 3, 5, 3, 5, 3, 5, 3, // 8 characteristics
            5,   // wounds
            2,   // fate
            3,   // talent 1
            100, // talent 2
            1,   // starting career
            2,   // choice group randomisation
        ]);

        // Steps 1-3: sex/race (out of scope for this test's assertions) + characteristics.
        var profile = HumanProfile();
        var mainProfile = CharacteristicGeneration.RollMainProfile(profile, dieSource);
        Assert.All(mainProfile.Values, v => Assert.Equal(8, v.Roll));
        Assert.All(mainProfile.Values, v => Assert.Equal(28, v.Value));

        // Shallya's Mercy: every characteristic is eligible (roll 8 < 11); apply to WS.
        var mercy = ShallyaMercy.Offer(
            CharacterKind.Standard, Characteristic.WS, racialBase: 20, roll: 8, alreadyUsed: false);
        Assert.True(mercy.IsSuccess);
        var finalWs = ShallyaMercy.Apply(mercy.Value);
        Assert.Equal(31, finalWs); // 20 + 11

        // Step 4: wounds and fate.
        var wounds = RandomTableRoll.Resolve(HumanWounds, dieSource.Roll(10));
        var fate = RandomTableRoll.Resolve(HumanFate, dieSource.Roll(10));
        Assert.Equal("11", wounds);
        Assert.Equal("2", fate);

        // Step 5: random talents (racial grant, step 6, is a caller-side fixed lookup --
        // no engine code, nothing to compose here).
        var talentCount = RaceFacts.RandomTalentCount(Race.Human);
        var talents = new List<string>();
        for (var i = 0; i < talentCount; i++)
        {
            talents.Add(RandomTableRoll.Resolve(HumanTalents, dieSource.Roll(100)));
        }
        Assert.Equal(["Acute Hearing", "Warrior Born"], talents);

        // Step 7: starting career (rolled once here; rolling twice is the caller's choice).
        var career = RandomTableRoll.Resolve(HumanCareers, dieSource.Roll(100));
        Assert.Equal("agitator", career);

        // Step 8: career choice groups.
        ChoiceGroup[] groups =
        [
            new(0, ["gossip", "academic-knowledge-history"]),
            new(1, ["concealment"]),
        ];
        var resolvedGroups = ChoiceGroupResolution.Resolve(groups, explicitSelections: null, randomiseWith: dieSource);
        Assert.Equal("academic-knowledge-history", resolvedGroups[0]);
        Assert.Equal("concealment", resolvedGroups[1]);
        Assert.All(resolvedGroups.Values, Assert.NotNull); // every group resolved -- a legal character

        // Step 9: Free Advance, within the starting career's scheme.
        var careerSummary = new CareerSummary(
            career, career, CareerTier.Basic, new HashSet<string>(), new CareerScheme(new Dictionary<AdvanceKey, int> { [AdvanceKey.WS] = 5 }),
            [], [], RaceRestriction: null, RequiresInsanity: false, IsCreature: false, VampireOnly: false);
        var facts = new CharacterFacts("human", IsNpc: false, IsVampire: false, HasInsanity: false, [], new HashSet<string>(), new HashSet<SkillRef>());
        var state = new AdvancementState(
            new Dictionary<AdvanceKey, int>(), careerSummary, new XpState(Total: 0, Spent: 0), facts, [], IsStartingCareer: true);
        var freeAdvance = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(AdvanceKey.WS, AlreadyUsed: false));

        Assert.True(freeAdvance.IsSuccess);
        Assert.Equal(5, freeAdvance.Value.UpdatedAdvanceTotal);
        Assert.Equal(0, freeAdvance.Value.XpCost);
    }
}
