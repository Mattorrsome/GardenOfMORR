using Microsoft.Extensions.DependencyInjection;
using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

/// <summary>
/// Parameterised over **every** rules list endpoint, so an endpoint added later that forgets the
/// filter fails here rather than shipping (`verification.md` §3). `/api/books` is deliberately
/// absent: it is the picker's own source and carries no <c>SourceBookId</c>.
/// </summary>
[Collection(PostgresCollection.Name)]
public class BookFilterTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    public static TheoryData<string> ListEndpoints =>
    [
        "/api/careers", "/api/skills", "/api/talents", "/api/weapons", "/api/armour",
        "/api/trappings", "/api/lores", "/api/spells", "/api/statblocks",
    ];

    private static readonly string[] AllBooks = ["WFRPCore", "NDM", "OWB"];

    [Theory]
    [MemberData(nameof(ListEndpoints))]
    public async Task NoBooksParam_ReturnsEveryBooksContent_AndIsNotFlaggedEmpty(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var (items, explicitlyEmpty) = await ListAsync(client, route);

        Assert.NotEmpty(items);
        Assert.False(explicitlyEmpty);
    }

    [Theory]
    [MemberData(nameof(ListEndpoints))]
    public async Task BooksParam_ExcludesEveryOtherBook_AndPartitionsTheWholeList(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var (all, _) = await ListAsync(client, route);

        var partitioned = 0;
        foreach (var book in AllBooks)
        {
            var (items, explicitlyEmpty) = await ListAsync(client, $"{route}?books={book}");
            Assert.False(explicitlyEmpty);
            Assert.All(items, item => Assert.Equal(book, item.GetProperty("book").GetString()));
            partitioned += items.Length;
        }

        // Every row belongs to exactly one book: nothing leaks across a filter, and nothing is
        // silently dropped by one either.
        Assert.Equal(all.Length, partitioned);
    }

    [Theory]
    [MemberData(nameof(ListEndpoints))]
    public async Task EmptyBooksParam_SelectsNothing_AndSaysSo(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var (items, explicitlyEmpty) = await ListAsync(client, $"{route}?books=");

        Assert.Empty(items);
        Assert.True(explicitlyEmpty);
    }

    [Theory]
    [MemberData(nameof(ListEndpoints))]
    public async Task ExplicitEmpty_IsADifferentResponseFromAFilterThatMatchedNothing(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var (empty, emptyFlag) = await ListAsync(client, $"{route}?books=");
        var (unmatched, unmatchedFlag) = await ListAsync(client, $"{route}?books=NoSuchBook");

        // Both lists are empty — a test asserting only that would pass under the fail-open bug
        // this rule exists to prevent. The flag is what distinguishes them.
        Assert.Empty(empty);
        Assert.Empty(unmatched);
        Assert.True(emptyFlag);
        Assert.False(unmatchedFlag);
    }

    [Fact]
    public async Task NoBooksParam_FallsBackToTheCallersUserBookPreferences()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<WFRP.Api.Data.AppDbContext>();
            var userId = await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "book-prefs", "Prefs");
            db.UserBookPreferences.Add(new WFRP.Api.Data.UserBookPreference
            {
                Id = Guid.NewGuid(), UserId = userId, SourceBookCode = "OWB", Enabled = true
            });
            db.UserBookPreferences.Add(new WFRP.Api.Data.UserBookPreference
            {
                Id = Guid.NewGuid(), UserId = userId, SourceBookCode = "WFRPCore", Enabled = false
            });
            await db.SaveChangesAsync();
        }

        var (items, explicitlyEmpty) = await ListAsync(client, "/api/statblocks");

        Assert.NotEmpty(items);
        Assert.False(explicitlyEmpty);
        Assert.All(items, item => Assert.Equal("OWB", item.GetProperty("book").GetString()));
    }

    [Fact]
    public async Task ExplicitBooksParam_OutranksUserBookPreferences()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<WFRP.Api.Data.AppDbContext>();
            var userId = await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "book-prefs-2", "Prefs2");
            db.UserBookPreferences.Add(new WFRP.Api.Data.UserBookPreference
            {
                Id = Guid.NewGuid(), UserId = userId, SourceBookCode = "OWB", Enabled = true
            });
            await db.SaveChangesAsync();
        }

        var (items, _) = await ListAsync(client, "/api/statblocks?books=WFRPCore");

        Assert.NotEmpty(items);
        Assert.All(items, item => Assert.Equal("WFRPCore", item.GetProperty("book").GetString()));
    }

    internal static async Task<(JsonElement[] Items, bool BooksExplicitlyEmpty)> ListAsync(
        HttpClient client, string route)
    {
        var response = await client.GetAsync(route);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return ([.. body.GetProperty("items").EnumerateArray()],
                body.GetProperty("booksExplicitlyEmpty").GetBoolean());
    }
}
