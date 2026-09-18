using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class SkillsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Theory]
    [InlineData("Basic")]
    [InlineData("Advanced")]
    public async Task TypeFilter_NarrowsToExactlyThatType(string type)
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (skills, _) = await BookFilterTests.ListAsync(client, $"/api/skills?type={type}");

        Assert.NotEmpty(skills);
        Assert.All(skills, s => Assert.Equal(type, s.GetProperty("type").GetString()));
    }

    [Fact]
    public async Task TypeFilter_TreatsLikeWildcardsAsLiteralCharacters()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        // A LIKE-semantics bug would let '%' match every row instead of zero.
        var (skills, _) = await BookFilterTests.ListAsync(client, "/api/skills?type=%");

        Assert.Empty(skills);
    }
}
