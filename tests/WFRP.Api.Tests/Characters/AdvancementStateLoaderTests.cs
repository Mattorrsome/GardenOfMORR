using WFRP.Api.Characters;

namespace WFRP.Api.Tests.Characters;

public class AdvancementStateLoaderTests
{
    [Fact]
    public void LoreLabels_SharedLoreSkill_FirstWins()
    {
        var labels = AdvancementStateLoader.LoreLabels([
            ("academic-knowledge", "Academic Knowledge", "Magic"),
            ("academic-knowledge", "Academic Knowledge", "Magic")]);

        var only = Assert.Single(labels);
        Assert.Equal("Academic Knowledge (Magic)", only.Value);
    }
}
