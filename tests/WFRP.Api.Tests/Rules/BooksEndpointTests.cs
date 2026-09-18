using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class BooksEndpointTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task ReturnsEveryBook_UnaffectedByTheBookFilter()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        // The picker's own source list: a `?books=` filter must never narrow it, or a caller
        // could never select a book they had not already selected.
        var (unfiltered, _) = await BookFilterTests.ListAsync(client, "/api/books");
        var (filtered, _) = await BookFilterTests.ListAsync(client, "/api/books?books=WFRPCore");

        Assert.NotEmpty(unfiltered);
        var codes = unfiltered.Select(b => b.GetProperty("code").GetString()).ToHashSet();
        Assert.Contains("WFRPCore", codes);
        Assert.Contains("NDM", codes);
        Assert.Contains("OWB", codes);
        Assert.Equal(unfiltered.Length, filtered.Length);
    }
}
