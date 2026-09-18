using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class StatBlocksTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task KindFilter_NarrowsToExactlyThatKind()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?kind=Animal");

        Assert.NotEmpty(statBlocks);
        Assert.All(statBlocks, s => Assert.Equal("Animal", s.GetProperty("kind").GetString()));
    }

    [Fact]
    public async Task FactionFilter_NarrowsToExactlyThatFaction()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?faction=Chaos");

        Assert.NotEmpty(statBlocks);
        Assert.All(statBlocks, s => Assert.Equal("Chaos", s.GetProperty("faction").GetString()));
    }

    [Fact]
    public async Task KindFilter_TreatsLikeWildcardsAsLiteralCharacters()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        // A LIKE-semantics bug would let '%' match every row instead of zero.
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?kind=%");

        Assert.Empty(statBlocks);
    }

    [Fact]
    public async Task FreeTextSearch_TreatsALiteralPercentAsALiteralCharacter_NotAWildcard()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        // Unescaped, a bare '%' becomes the pattern '%%%' and matches every name. Escaped, it
        // requires a literal '%' character in the name — which no stat block has.
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?q=%25");

        Assert.Empty(statBlocks);
    }
}
