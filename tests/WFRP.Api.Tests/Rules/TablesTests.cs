using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class TablesTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task NamespacedCode_ReturnsTheTableAndItsEntries()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var table = await factory.CreateClient().GetFromJsonAsync<JsonElement>("/api/tables/WFRPCore:9-1");

        Assert.Equal("WFRPCore:9-1", table.GetProperty("code").GetString());
        Assert.Equal("WFRPCore", table.GetProperty("book").GetString());
        Assert.NotEmpty(table.GetProperty("entries").EnumerateArray());
    }

    [Theory]
    [InlineData("bogus")]           // no colon at all — a bare key is never valid
    [InlineData("NoSuchBook:2-5")]  // the book half does not resolve
    [InlineData("WFRPCore:99-9")]   // the table-code half does not resolve
    public async Task UnresolvableCode_Is404WithAnEnvelopeNamingIt(string code)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync($"/api/tables/{code}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("table_not_found", body.GetProperty("code").GetString());
        Assert.Contains(code, body.GetProperty("message").GetString());

        // A refusal is not the immutable artifact; it must not be cached alongside it for a year.
        Assert.Null(response.Headers.ETag);
        Assert.Null(response.Headers.CacheControl);
    }
}
