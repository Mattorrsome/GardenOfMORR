using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Settings;

[Collection(PostgresCollection.Name)]
public class SettingsEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Get_Unauthenticated_Returns401()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var response = await client.GetAsync("/api/settings/books");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Get_DefaultsEveryBookToEnabledTrue_WhenTheCallerHasNoPreferenceRowsAtAll()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-1", "Settings1");

        var books = await GetBooksAsync(client);

        Assert.NotEmpty(books);
        Assert.All(books, b => Assert.True(b.Enabled));
        Assert.Contains(books, b => b.Code == "WFRPCore");
    }

    [Fact]
    public async Task Put_PersistsAndIsReflectedOnNextGet()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-2", "Settings2");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        // WFRPCore gets its own explicit row too — once ANY row exists, a book without one of its
        // own is excluded (BookFilter's real semantics, see the mirror test below), so proving
        // "persists" for both a true and a false value needs both written explicitly.
        var response = await PutBooksAsync(client, token, ("OWB", false), ("WFRPCore", true));
        response.EnsureSuccessStatusCode();

        var books = await GetBooksAsync(client);
        Assert.False(books.Single(b => b.Code == "OWB").Enabled);
        Assert.True(books.Single(b => b.Code == "WFRPCore").Enabled);
    }

    [Fact]
    public async Task Get_MirrorsBookFilterSemantics_OnceAnyPreferenceRowExists()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-mirror", "SettingsMirror");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        // Only OWB gets an explicit row — every other catalog book has none.
        var putResponse = await PutBooksAsync(client, token, ("OWB", true));
        putResponse.EnsureSuccessStatusCode();

        var books = await GetBooksAsync(client);

        var statBlocksResponse = await client.GetAsync("/api/statblocks");
        var body = await statBlocksResponse.Content.ReadFromJsonAsync<JsonElement>();
        var booksActuallyReturned = body.GetProperty("items").EnumerateArray()
            .Select(i => i.GetProperty("book").GetString())
            .ToHashSet();

        Assert.True(books.Single(b => b.Code == "OWB").Enabled);
        Assert.Contains("OWB", booksActuallyReturned);

        // BookFilter excludes a book with no row of its own the moment ANY row exists — GET must
        // report exactly that, never a default-true for the books the rules endpoints actually hide.
        foreach (var book in books.Where(b => b.Code != "OWB"))
        {
            Assert.False(book.Enabled);
            Assert.DoesNotContain(book.Code, booksActuallyReturned);
        }
    }

    [Fact]
    public async Task Put_DuplicateCodeInOneRequest_LastOneWins_WithNoUniqueConstraintFailure()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-dup", "SettingsDup");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var request = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new
            {
                books = new[]
                {
                    new { code = "OWB", enabled = true },
                    new { code = "OWB", enabled = false },
                }
            })
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var response = await client.SendAsync(request);

        Assert.True(response.IsSuccessStatusCode, $"Expected success, got {response.StatusCode}");

        var books = await GetBooksAsync(client);
        Assert.False(books.Single(b => b.Code == "OWB").Enabled); // the later entry in the request wins
    }

    [Fact]
    public async Task Put_UnknownBookCode_IsDroppedSilently_AndStillReturns204()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var userId = await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-unknown", "SettingsUnknown");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var response = await PutBooksAsync(client, token, ("NoSuchBook", true));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.False(await db.UserBookPreferences.AnyAsync(p => p.UserId == userId && p.SourceBookCode == "NoSuchBook"));
    }

    [Fact]
    public async Task Put_NullBooksArray_Returns400()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-nullbody", "SettingsNullBody");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var request = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new { })
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Put_EntryWithNullCode_IsSkippedSafely_OtherEntriesStillApply()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-nullcode", "SettingsNullCode");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var request = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new
            {
                books = new object[] { new { code = (string?)null, enabled = true }, new { code = "OWB", enabled = false } }
            })
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var books = await GetBooksAsync(client);
        Assert.False(books.Single(b => b.Code == "OWB").Enabled);
    }

    [Fact]
    public async Task Put_WithoutAntiforgeryToken_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "settings-3", "Settings3");

        var response = await client.PutAsJsonAsync("/api/settings/books",
            new { books = new[] { new { code = "OWB", enabled = false } } });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

        var books = await GetBooksAsync(client);
        Assert.True(books.Single(b => b.Code == "OWB").Enabled);
    }

    [Fact]
    public async Task Put_Unauthenticated_Returns401()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var response = await client.PutAsJsonAsync("/api/settings/books",
            new { books = new[] { new { code = "OWB", enabled = false } } });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task InitiativeSetting_DefaultsToFalse()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "init-default", "InitDefault");

        Assert.False(await GetInitiativeAsync(client));
    }

    [Fact]
    public async Task InitiativeSetting_PutThenGet_RoundTrips()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "init-rt", "InitRt");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var response = await PutInitiativeAsync(client, token, true);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.True(await GetInitiativeAsync(client));
    }

    [Fact]
    public async Task InitiativeSetting_IsPerUser()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var clientA = factory.CreateAuthClient();
        var clientB = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(clientA, db, "Google", "init-a", "InitA");
        await TestAuth.CompleteFirstLoginAsync(clientB, db, "Google", "init-b", "InitB");
        var token = await TestAuth.GetAntiforgeryTokenAsync(clientA);

        (await PutInitiativeAsync(clientA, token, true)).EnsureSuccessStatusCode();

        Assert.True(await GetInitiativeAsync(clientA));
        Assert.False(await GetInitiativeAsync(clientB));
    }

    [Fact]
    public async Task InitiativeSetting_PutWithoutAntiforgery_IsRefused()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "init-csrf", "InitCsrf");

        var response = await client.PutAsJsonAsync("/api/settings/initiative", new { playersRollInitiative = true });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(await GetInitiativeAsync(client));
    }

    private static async Task<bool> GetInitiativeAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/settings/initiative");
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("playersRollInitiative").GetBoolean();
    }

    private static async Task<HttpResponseMessage> PutInitiativeAsync(HttpClient client, string token, bool value)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, "/api/settings/initiative")
        {
            Content = JsonContent.Create(new { playersRollInitiative = value })
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    private static async Task<List<BookSettingRow>> GetBooksAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/settings/books");
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<List<BookSettingRow>>())!;
    }

    private static async Task<HttpResponseMessage> PutBooksAsync(
        HttpClient client, string antiforgeryToken, params (string Code, bool Enabled)[] books)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new { books = books.Select(b => new { code = b.Code, enabled = b.Enabled }) })
        };
        request.Headers.Add("X-XSRF-TOKEN", antiforgeryToken);
        return await client.SendAsync(request);
    }

    private record BookSettingRow(string Code, string Title, string? Description, bool Enabled);
}
