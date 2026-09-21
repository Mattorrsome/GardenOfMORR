using WFRP.Rules.Advancement;
using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Covers the Shallya's Mercy rows of story 15's I/O & Edge-Case Matrix (`rules-engine.md` §3).</summary>
public class ShallyaMercyTests
{
    [Fact]
    public void RollBelowEleven_OfferedAndApplied_ReplacementIsAnIncrease()
    {
        var result = ShallyaMercy.Offer(CharacterKind.Standard, Characteristic.WS, racialBase: 30, roll: 8, alreadyUsed: false);

        Assert.True(result.IsSuccess);
        Assert.True(result.Value.ReplacementValue > result.Value.OriginalValue);
        Assert.Equal(41, result.Value.ReplacementValue); // 30 + 11
        Assert.Equal(41, ShallyaMercy.Apply(result.Value));
    }

    [Fact]
    public void RollElevenOrHigher_NotOffered_ReplacementWouldBeADowngrade()
    {
        var result = ShallyaMercy.Offer(CharacterKind.Standard, Characteristic.WS, racialBase: 30, roll: 11, alreadyUsed: false);

        Assert.False(result.IsSuccess);
        Assert.Equal("shallya-mercy-not-an-increase", result.Refusal!.Code);
    }

    [Fact]
    public void SecondaryProfile_MainProfileOnly_IsCompileTimeImpossible()
    {
        // Wounds and Fate Points cannot be passed at all: ShallyaMercy.Offer's `characteristic`
        // parameter is typed as Characteristic, the eight-value Main Profile enum -- there is no
        // W or FP member to construct a call with. This test pins that the enum stays that shape.
        var names = Enum.GetNames<Characteristic>();

        Assert.Equal(8, names.Length);
        Assert.DoesNotContain("W", names);
        Assert.DoesNotContain("FP", names);
    }

    [Fact]
    public void Vampire_NeverOffered_RegardlessOfRoll()
    {
        var result = ShallyaMercy.Offer(CharacterKind.Vampire, Characteristic.WS, racialBase: 30, roll: 2, alreadyUsed: false);

        Assert.False(result.IsSuccess);
        Assert.Equal("shallya-mercy-vampire", result.Refusal!.Code);
    }

    [Fact]
    public void AlreadyUsed_Refuses_ExactlyOncePerCharacterEver()
    {
        var result = ShallyaMercy.Offer(CharacterKind.Standard, Characteristic.WS, racialBase: 30, roll: 5, alreadyUsed: true);

        Assert.False(result.IsSuccess);
        Assert.Equal("shallya-mercy-exhausted", result.Refusal!.Code);
    }
}
