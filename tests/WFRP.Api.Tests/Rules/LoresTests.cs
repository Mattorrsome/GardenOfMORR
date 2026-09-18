using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class LoresTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Lores_ExcludeNpcOnlyByDefault_AndIncludeThemWhenAsked()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var (byDefault, _) = await BookFilterTests.ListAsync(client, "/api/lores");
        var (withNpcOnly, _) = await BookFilterTests.ListAsync(client, "/api/lores?includeNpcOnly=true");

        // The character builder never offers Dark Lores, the Lore of Nagash or the Lore of Spirits;
        // the NPC maker asks for them explicitly.
        Assert.All(byDefault, lore => Assert.False(lore.GetProperty("isNpcOnly").GetBoolean()));
        Assert.Contains(withNpcOnly, lore => lore.GetProperty("isNpcOnly").GetBoolean());
        Assert.True(withNpcOnly.Length > byDefault.Length);
    }
}
