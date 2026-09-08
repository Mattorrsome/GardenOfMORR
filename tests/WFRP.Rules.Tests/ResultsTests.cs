using Xunit;

namespace WFRP.Rules.Tests;

public class ResultsTests
{
    [Fact]
    public void Success_CarriesTheValue()
    {
        var result = Result<int>.Success(42);

        Assert.True(result.IsSuccess);
        Assert.Equal(42, result.Value);
        Assert.Null(result.Refusal);
    }

    [Fact]
    public void Refuse_CarriesTheRefusalAndThrowsOnValueAccess()
    {
        var result = Result<int>.Refuse("some-code", "Some rule text.", "someField");

        Assert.False(result.IsSuccess);
        Assert.Equal("some-code", result.Refusal!.Code);
        Assert.Equal("Some rule text.", result.Refusal.Message);
        Assert.Equal("someField", result.Refusal.Field);
        Assert.Throws<InvalidOperationException>(() => result.Value);
    }
}
