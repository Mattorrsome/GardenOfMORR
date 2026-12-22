using Microsoft.Extensions.DependencyInjection;
using System.Net;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests;

/// <summary>
/// SECURITY-CRITICAL: blocking an account must end that user's access on their very next
/// request — no server restart, no waiting for cookie expiry. This is what the story exists to prove.
/// </summary>
[Collection(PostgresCollection.Name)]
public class RevocationTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();
    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task BlockingAccount_EndsLiveSession_OnVeryNextRequest()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "block-me", "Grethe");

        var meBefore = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, meBefore.StatusCode);

        db.BlockedAccounts.Add(new BlockedAccount
        {
            Id = Guid.NewGuid(), Provider = "Google", ProviderSubjectId = "block-me", CreatedUtc = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        // No new login, no expiry wait — same cookie, next request, immediately refused.
        var meAfter = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, meAfter.StatusCode);
    }

    [Fact]
    public async Task RemovingAdminFlag_DoesNotEndSession_ButRemovesAdminAccess()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "admin-3", "Operator3", isAdmin: true);

        var entry = await db.AllowlistEntries.SingleAsync(e => e.Provider == "Google" && e.ProviderSubjectId == "admin-3");
        db.AllowlistEntries.Remove(entry);
        await db.SaveChangesAsync();

        var me = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);

        var admin = await client.GetAsync("/api/admin/allowlist");
        Assert.Equal(HttpStatusCode.Forbidden, admin.StatusCode);
    }
}
