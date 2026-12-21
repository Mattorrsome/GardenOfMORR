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
public class FirstLoginTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();
    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task UnknownAccount_FirstLogin_ProvisionalThenCompleteProfile_IssuesRealSession()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var loginResponse = await client.GetAsync("/__test/simulate-login/Google/user-42");
        Assert.Equal(HttpStatusCode.Redirect, loginResponse.StatusCode);

        // Provisional cookie only — no real session yet.
        var meBeforeProfile = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, meBeforeProfile.StatusCode);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var completeResponse = await TestAuth.PostWithTokenAsync(
            client, "/api/auth/complete-profile", new { displayName = "Grethe" }, token);
        Assert.Equal(HttpStatusCode.Created, completeResponse.StatusCode);

        var meAfter = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, meAfter.StatusCode);
        var body = await meAfter.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Grethe", body.GetProperty("displayName").GetString());

        Assert.Equal(1, await db.AppUsers.CountAsync());
    }

    [Fact]
    public async Task CompleteProfile_DisplayNameAlreadyTaken_Returns409AndCreatesNoRow()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var firstClient = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(firstClient, db, "Google", "user-a", "Taken");

        var secondClient = factory.CreateAuthClient();
        await secondClient.GetAsync("/__test/simulate-login/Google/user-b");
        var token = await TestAuth.GetAntiforgeryTokenAsync(secondClient);
        var response = await TestAuth.PostWithTokenAsync(secondClient, "/api/auth/complete-profile", new { displayName = "Taken" }, token);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.False(await db.AppUsers.AnyAsync(u => u.Provider == "Google" && u.ProviderSubjectId == "user-b"));
    }

    [Fact]
    public async Task BlockedAccount_WithProvisionalCookie_CompleteProfileReturns401_CreatesNoUser()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var login = await client.GetAsync("/__test/simulate-login/Google/blocked-mid");
        Assert.Equal("/auth/complete-profile", login.Headers.Location!.OriginalString);

        db.BlockedAccounts.Add(new BlockedAccount
        {
            Id = Guid.NewGuid(), Provider = "Google", ProviderSubjectId = "blocked-mid", CreatedUtc = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var response = await TestAuth.PostWithTokenAsync(client, "/api/auth/complete-profile", new { displayName = "Sneaky" }, token);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.False(db.AppUsers.Any(u => u.ProviderSubjectId == "blocked-mid"));
    }

    [Fact]
    public async Task CompleteProfile_NoProvisionalCookie_Returns401()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var response = await TestAuth.PostWithTokenAsync(client, "/api/auth/complete-profile", new { displayName = "Nobody" }, token);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
