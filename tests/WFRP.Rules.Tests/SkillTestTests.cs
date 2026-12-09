using Xunit;

namespace WFRP.Rules.Tests;

public class SkillTestTests
{
    [Fact]
    public void UntrainedBasicSkill_TestsHalfCharacteristicRoundedUp()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("skillTest")[0];
        var characteristic = fixture.GetProperty("characteristic").GetInt32();
        var expectedTarget = fixture.GetProperty("expectedTarget").GetInt32();

        var result = SkillTest.Test(characteristic, SkillType.Basic, isTrained: false, modifier: 0, roll: 1);

        Assert.True(result.IsSuccess);
        Assert.Equal(expectedTarget, result.Value.Target);
    }

    [Fact]
    public void UntrainedAdvancedSkill_RefusesRegardlessOfCharacteristic()
    {
        var result = SkillTest.Test(50, SkillType.Advanced, isTrained: false, modifier: 0, roll: 1);

        Assert.False(result.IsSuccess);
        Assert.Equal("advanced-untrained", result.Refusal!.Code);
        Assert.Contains("cannot be attempted untrained", result.Refusal.Message);
    }

    [Theory]
    [InlineData(SkillType.Basic, true)]
    [InlineData(SkillType.Basic, false)]
    [InlineData(SkillType.Advanced, true)]
    [InlineData(SkillType.Advanced, false)]
    public void AbsentCharacteristic_AlwaysRefusesRegardlessOfSkillTypeOrTraining(SkillType skillType, bool isTrained)
    {
        var result = SkillTest.Test(null, skillType, isTrained, modifier: 0, roll: 50);

        Assert.False(result.IsSuccess);
        Assert.Equal("absent-characteristic", result.Refusal!.Code);
    }

    [Fact]
    public void TrainedSkill_TestsCharacteristicPlusModifier()
    {
        var result = SkillTest.Test(40, SkillType.Advanced, isTrained: true, modifier: 10, roll: 1);

        Assert.True(result.IsSuccess);
        Assert.Equal(50, result.Value.Target);
    }

    [Fact]
    public void RollExactlyOnTarget_SucceedsAtZeroDegrees()
    {
        var result = SkillTest.Test(50, SkillType.Advanced, isTrained: true, modifier: 0, roll: 50);

        Assert.True(result.Value.Success);
        Assert.Equal(0, result.Value.Degrees);
    }

    [Fact]
    public void Roll23BelowTarget_SucceedsAtTwoDegrees()
    {
        var result = SkillTest.Test(73, SkillType.Advanced, isTrained: true, modifier: 0, roll: 50);

        Assert.True(result.Value.Success);
        Assert.Equal(2, result.Value.Degrees);
    }

    [Fact]
    public void Roll31AboveTarget_FailsAtThreeDegrees()
    {
        var result = SkillTest.Test(50, SkillType.Advanced, isTrained: true, modifier: 0, roll: 81);

        Assert.False(result.Value.Success);
        Assert.Equal(3, result.Value.Degrees);
    }

    [Theory]
    [InlineData(Difficulty.VeryEasy, 30)]
    [InlineData(Difficulty.Easy, 20)]
    [InlineData(Difficulty.Routine, 10)]
    [InlineData(Difficulty.Average, 0)]
    [InlineData(Difficulty.Challenging, -10)]
    [InlineData(Difficulty.Hard, -20)]
    [InlineData(Difficulty.VeryHard, -30)]
    public void Difficulty_Modifiers_AreThePrintedSteps(Difficulty difficulty, int expected) =>
        Assert.Equal(expected, Difficulties.Modifier(difficulty));
}
