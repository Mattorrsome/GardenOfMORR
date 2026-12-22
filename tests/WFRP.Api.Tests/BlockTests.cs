using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests;

[Collection(PostgresCollection.Name)]
public class BlockTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();
    public Task DisposeAsync() => Task.CompletedTask;

    private async Task<(ApiFactory Factory, HttpClient Admin, AppDbContext Db, string Token)> AdminAsync(string subject)
    {
        var factory = new ApiFactory(fixture.ConnectionString);
        var admin = factory.CreateAuthClient();
        var db = factory.Services.CreateScope().ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(admin, db, "Google", subject, "Admin " + subject, isAdmin: true);
        return (factory, admin, db, await TestAuth.GetAntiforgeryTokenAsync(admin));
    }

    private static async Task<string> CodeAsync(HttpResponseMessage r) =>
        (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString()!;

    [Fact]
    public async Task AdminBlocksUser_EndsTheirSession_AndRefusesNextSignIn()
    {
        var (factory, admin, db, token) = await AdminAsync("admin-b1");
        await using var _ = factory;
        var friend = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(friend, db, "Discord", "friend-b1", "Friend");

        var response = await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "Friend" }, token);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal("/api/admin/blocks/Discord/friend-b1", response.Headers.Location!.OriginalString);
        Assert.Equal(HttpStatusCode.Unauthorized, (await friend.GetAsync("/api/auth/me")).StatusCode);
        var login = await friend.GetAsync("/__test/simulate-login/Discord/friend-b1");
        Assert.Equal("/auth/not-authorized", login.Headers.Location!.OriginalString);
    }

    [Fact]
    public async Task AdminUnblocks_ReturningUserGetsSessionDirectly()
    {
        var (factory, admin, db, token) = await AdminAsync("admin-b2");
        await using var _ = factory;
        var friend = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(friend, db, "Discord", "friend-b2", "Friend");
        await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "Friend" }, token);

        var del = await TestAuth.DeleteWithTokenAsync(admin, "/api/admin/blocks/Discord/friend-b2", token);
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);

        var login = await friend.GetAsync("/__test/simulate-login/Discord/friend-b2");
        Assert.Equal("/", login.Headers.Location!.OriginalString);
        Assert.Equal(HttpStatusCode.OK, (await friend.GetAsync("/api/auth/me")).StatusCode);
        var again = await TestAuth.DeleteWithTokenAsync(admin, "/api/admin/blocks/Discord/friend-b2", token);
        Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
    }

    [Fact]
    public async Task BlockTwice_Returns409()
    {
        var (factory, admin, db, token) = await AdminAsync("admin-b3");
        await using var _ = factory;
        await TestAuth.CompleteFirstLoginAsync(factory.CreateAuthClient(), db, "Discord", "friend-b3", "Friend");
        await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "Friend" }, token);

        var response = await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "Friend" }, token);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("block_exists", await CodeAsync(response));
    }

    [Fact]
    public async Task BlockUnknownDisplayName_Returns404()
    {
        var (factory, admin, _, token) = await AdminAsync("admin-b4");
        await using var _f = factory;

        var response = await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "Nobody" }, token);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("user_not_found", await CodeAsync(response));
    }

    [Fact]
    public async Task BlockBlankDisplayName_Returns400()
    {
        var (factory, admin, _, token) = await AdminAsync("admin-b5");
        await using var _f = factory;

        var response = await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "  " }, token);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("display_name_required", await CodeAsync(response));
    }

    [Fact]
    public async Task AdminBlocksSelf_Returns400_AndCreatesNoRow()
    {
        var (factory, admin, db, token) = await AdminAsync("admin-b6");
        await using var _f = factory;

        var response = await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "Admin admin-b6" }, token);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("cannot_block_self", await CodeAsync(response));
        Assert.False(await db.BlockedAccounts.AnyAsync(b => b.ProviderSubjectId == "admin-b6"));
    }

    [Fact]
    public async Task GetBlocks_ListsLinkedDisplayName()
    {
        var (factory, admin, db, token) = await AdminAsync("admin-b7");
        await using var _f = factory;
        await TestAuth.CompleteFirstLoginAsync(factory.CreateAuthClient(), db, "Discord", "friend-b7", "Friend");
        await TestAuth.PostWithTokenAsync(admin, "/api/admin/blocks", new { displayName = "Friend" }, token);

        var list = await admin.GetFromJsonAsync<JsonElement>("/api/admin/blocks");

        var row = Assert.Single(list.EnumerateArray());
        Assert.Equal("Discord", row.GetProperty("provider").GetString());
        Assert.Equal("friend-b7", row.GetProperty("providerSubjectId").GetString());
        Assert.Equal("Friend", row.GetProperty("linkedDisplayName").GetString());
    }

    [Fact]
    public async Task NonAdmin_CallingBlocks_Returns403()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        var db = factory.Services.CreateScope().ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Discord", "plain-b8", "Plain");

        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/admin/blocks")).StatusCode);
    }
}
