using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests;

/// <summary>Every state-changing endpoint rejects a request without a valid anti-forgery token.</summary>
[Collection(PostgresCollection.Name)]
public class AntiForgeryTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();
    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task CompleteProfile_WithoutToken_Returns400()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var response = await client.PostAsJsonAsync("/api/auth/complete-profile", new { displayName = "Nobody" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Logout_WithoutToken_Returns400()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var response = await client.PostAsync("/api/auth/logout", null);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task AdminAddAllowlist_WithoutToken_Returns400_AndCreatesNoRow()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "admin-4", "Operator4", isAdmin: true);

        var response = await client.PostAsJsonAsync("/api/admin/allowlist", new { provider = "Discord", providerSubjectId = "friend-5" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(await db.AllowlistEntries.AnyAsync(e => e.Provider == "Discord" && e.ProviderSubjectId == "friend-5"));
    }

    [Fact]
    public async Task AdminDeleteAllowlist_WithoutToken_Returns400_AndLeavesRow()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "admin-5", "Operator5", isAdmin: true);
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        await TestAuth.PostWithTokenAsync(client, "/api/admin/allowlist", new { provider = "Discord", providerSubjectId = "friend-6" }, token);

        var response = await client.DeleteAsync("/api/admin/allowlist/Discord/friend-6");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.True(await db.AllowlistEntries.AnyAsync(e => e.Provider == "Discord" && e.ProviderSubjectId == "friend-6"));
    }

    [Fact]
    public async Task AdminBlock_WithoutToken_Returns400_AndCreatesNoRow()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "admin-6", "Operator6", isAdmin: true);
        await TestAuth.CompleteFirstLoginAsync(factory.CreateAuthClient(), db, "Discord", "friend-7", "Friend7");

        var response = await client.PostAsJsonAsync("/api/admin/blocks", new { displayName = "Friend7" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(await db.BlockedAccounts.AnyAsync(b => b.ProviderSubjectId == "friend-7"));
    }

    [Fact]
    public async Task AdminUnblock_WithoutToken_Returns400_AndLeavesRow()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "admin-7", "Operator7", isAdmin: true);
        await TestAuth.CompleteFirstLoginAsync(factory.CreateAuthClient(), db, "Discord", "friend-8", "Friend8");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        await TestAuth.PostWithTokenAsync(client, "/api/admin/blocks", new { displayName = "Friend8" }, token);

        var response = await client.DeleteAsync("/api/admin/blocks/Discord/friend-8");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.True(await db.BlockedAccounts.AnyAsync(b => b.ProviderSubjectId == "friend-8"));
    }
}
