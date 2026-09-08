using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

public class TradeResolutionTests
{
    [Fact]
    public void Gunsmith_ResolvesToAgility_UsingTheRealMappingFile()
    {
        var mapping = FixtureFile.TradeCharacteristics();

        var result = TradeResolution.ResolveTradeCharacteristic("Gunsmith", mapping);

        Assert.True(result.IsSuccess);
        Assert.Equal(Characteristic.Ag, result.Value);
    }

    [Theory]
    [InlineData("Apothecary", Characteristic.Int)]
    [InlineData("Armourer", Characteristic.S)]
    [InlineData("Artist", Characteristic.Ag)]
    [InlineData("Cook", Characteristic.Int)]
    [InlineData("Smith", Characteristic.S)]
    [InlineData("Weaponsmith", Characteristic.S)]
    public void EveryPrintedSpecialisation_ResolvesPerTheInjectedMapping(string specialisation, Characteristic expected)
    {
        var mapping = FixtureFile.TradeCharacteristics();

        var result = TradeResolution.ResolveTradeCharacteristic(specialisation, mapping);

        Assert.True(result.IsSuccess);
        Assert.Equal(expected, result.Value);
    }

    [Fact]
    public void UnlistedSpecialisation_RefusesAndNamesIt()
    {
        var mapping = FixtureFile.TradeCharacteristics();

        var result = TradeResolution.ResolveTradeCharacteristic("Cartographer", mapping);

        Assert.False(result.IsSuccess);
        Assert.Equal("trade-specialisation-unknown", result.Refusal!.Code);
        Assert.Contains("Cartographer", result.Refusal.Message);
    }
}
