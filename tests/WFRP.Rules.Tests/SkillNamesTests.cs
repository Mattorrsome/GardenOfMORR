using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

public class SkillNamesTests
{
    [Theory]
    [InlineData("Common Knowledge", "the Empire", "Common Knowledge: The Empire")]
    [InlineData("Academic Knowledge", "any three", "Academic Knowledge: Any three")]
    [InlineData("Speak Language", "Thieves' Tongue", "Speak Language: Thieves' Tongue")]
    [InlineData("Dodge Blow", null, "Dodge Blow")]
    public void SkillName_CapitalisesFirstLetterOnly(string name, string? spec, string expected) =>
        Assert.Equal(expected, SkillNames.SkillName(name, spec));

    [Theory]
    [InlineData("Speak Language", "reikspiel", "Speak Language (Reikspiel)")]
    [InlineData("Dodge Blow", null, "Dodge Blow")]
    public void TestLineName_BracketsTheSpecialisation(string name, string? spec, string expected) =>
        Assert.Equal(expected, SkillNames.TestLineName(name, spec));
}
