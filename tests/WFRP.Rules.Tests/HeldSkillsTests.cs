using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

public class HeldSkillsTests
{
    [Fact]
    public void Merge_RepeatedSkill_AddsTen() =>
        Assert.Equal(
            [new HeldSkill("intimidate", null, 10)],
            HeldSkills.Merge([new HeldSkill("intimidate", null, 0)], [new HeldSkill("intimidate", null, 0)]));

    [Fact]
    public void Merge_CapsAtTwenty() =>
        Assert.Equal(
            [new HeldSkill("intimidate", null, 20)],
            HeldSkills.Merge([new HeldSkill("intimidate", null, 20)], [new HeldSkill("intimidate", null, 0)]));

    [Fact]
    public void Merge_DifferentSpecialisation_IsANewSkill() =>
        Assert.Equal(
            [new HeldSkill("speak-language", "Reikspiel", 0), new HeldSkill("speak-language", "Dark Tongue", 0)],
            HeldSkills.Merge(
                [new HeldSkill("speak-language", "Reikspiel", 0)],
                [new HeldSkill("speak-language", "Dark Tongue", 0)]));

    [Fact]
    public void Merge_SpecialisationMatchIgnoresCase() =>
        Assert.Equal(
            [new HeldSkill("speak-language", "Reikspiel", 10)],
            HeldSkills.Merge(
                [new HeldSkill("speak-language", "Reikspiel", 0)],
                [new HeldSkill("speak-language", "reikspiel", 0)]));
}
