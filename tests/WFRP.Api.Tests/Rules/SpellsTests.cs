using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class SpellsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task LoreFilter_NarrowsToExactlyThatLore()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (spells, _) = await BookFilterTests.ListAsync(client, "/api/spells?lore=the-lore-of-fire");

        Assert.NotEmpty(spells);
        Assert.All(spells, s => Assert.Equal("the-lore-of-fire", s.GetProperty("loreSlug").GetString()));
    }

    [Fact]
    public async Task LoreFilter_TreatsLikeWildcardsAsLiteralCharacters()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        // A LIKE-semantics bug would let '%' match every row instead of zero.
        var (spells, _) = await BookFilterTests.ListAsync(client, "/api/spells?lore=%");

        Assert.Empty(spells);
    }
}
