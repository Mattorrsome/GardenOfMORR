using Microsoft.Extensions.DependencyInjection;
using System.Net;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests;

/// <summary>
/// SECURITY-CRITICAL: deleting an AllowlistEntry must end that user's access on their very next
/// request — no server restart, no waiting for cookie expiry. This is what the story exists to prove.
/// </summary>
[Collection(PostgresCollection.Name)]
public class RevocationTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();
    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task DeletingAllowlistEntry_EndsLiveSession_OnVeryNextRequest()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "revoke-me", "Grethe");

        var meBefore = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, meBefore.StatusCode);

        var entry = await db.AllowlistEntries.SingleAsync(e => e.Provider == "Google" && e.ProviderSubjectId == "revoke-me");
        db.AllowlistEntries.Remove(entry);
        await db.SaveChangesAsync();

        // No new login, no expiry wait — same cookie, next request, immediately refused.
        var meAfter = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, meAfter.StatusCode);
    }

    [Fact]
    public async Task DeletingAllowlistEntry_EndsLiveSession_ViaAdminDeleteEndpoint()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var adminClient = factory.CreateAuthClient();
        var friendClient = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(adminClient, db, "Google", "admin-3", "Operator3", isAdmin: true);
        await TestAuth.CompleteFirstLoginAsync(friendClient, db, "Discord", "friend-4", "Friend");

        var friendMeBefore = await friendClient.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, friendMeBefore.StatusCode);

        var token = await TestAuth.GetAntiforgeryTokenAsync(adminClient);
        var deleteResponse = await TestAuth.DeleteWithTokenAsync(adminClient, "/api/admin/allowlist/Discord/friend-4", token);
        Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);

        var friendMeAfter = await friendClient.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, friendMeAfter.StatusCode);
    }
}
