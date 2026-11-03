using WFRP.Api.Export;
using Xunit;

namespace WFRP.Api.Tests.Export;

public class MarkdownTextTests
{
    [Theory]
    [InlineData(3, "SB", "1d10+3")]
    [InlineData(0, "SB-4", "1d10")]
    [InlineData(-2, "SB-4", "1d10-2")]
    [InlineData(null, "SB", "1d10+SB")]
    public void DamageText(int? damage, string formula, string expected) =>
        Assert.Equal(expected, MarkdownText.DamageText(damage, formula));
}
