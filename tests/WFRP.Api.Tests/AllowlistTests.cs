using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests;

[Collection(PostgresCollection.Name)]
public class AllowlistTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();
    public Task DisposeAsync() => Task.CompletedTask;

    [Theory]
    [InlineData("/signin-google")]
    [InlineData("/signin-discord")]
    public async Task OAuthCallbackFailure_RedirectsToSignInFailedPage(string callback)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient(); // no auto-redirect
        // No state/correlation cookie: the remote handler fails exactly as a cancelled or forged callback does.
        var response = await client.GetAsync($"{callback}?error=access_denied");
        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal("/auth/sign-in-failed", response.Headers.Location!.OriginalString);
        // Default cookie name for the "Session" scheme is ".AspNetCore.Session".
        var setCookies = response.Headers.TryGetValues("Set-Cookie", out var v) ? v : [];
        Assert.DoesNotContain(setCookies, c => c.Contains("Session"));
    }

    [Fact]
    public async Task RefusedSignIn_LogsProviderAndSubjectId_IssuesNoCookie()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using (var seedScope = factory.Services.CreateScope())
        {
            var seedDb = seedScope.ServiceProvider.GetRequiredService<AppDbContext>();
            seedDb.BlockedAccounts.Add(new BlockedAccount
            {
                Id = Guid.NewGuid(), Provider = "Google", ProviderSubjectId = "blocked-1", CreatedUtc = DateTime.UtcNow
            });
            await seedDb.SaveChangesAsync();
        }

        var originalOut = Console.Out;
        var captured = new StringWriter();
        Console.SetOut(captured);
        HttpResponseMessage response;
        try
        {
            response = await client.GetAsync("/__test/simulate-login/Google/blocked-1");
        }
        finally
        {
            Console.SetOut(originalOut);
        }

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal("/auth/not-authorized", response.Headers.Location!.OriginalString);
        Assert.False(response.Headers.Contains("Set-Cookie"));

        using var logged = JsonDocument.Parse(captured.ToString().Trim());
        Assert.Equal("signin_refused", logged.RootElement.GetProperty("event").GetString());
        Assert.Equal("Google", logged.RootElement.GetProperty("provider").GetString());
        Assert.Equal("blocked-1", logged.RootElement.GetProperty("providerSubjectId").GetString());

        // No email, no display name, nothing else — provider + subject id and that's it.
        var propertyNames = logged.RootElement.EnumerateObject().Select(p => p.Name).ToList();
        Assert.Equal(["event", "provider", "providerSubjectId"], propertyNames);
    }

    [Fact]
    public async Task UnknownAccount_SignIn_RedirectsToCompleteProfile()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var response = await client.GetAsync("/__test/simulate-login/Discord/stranger-1");

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal("/auth/complete-profile", response.Headers.Location!.OriginalString);
    }

    [Fact]
    public async Task AdminAddsEntry_RepeatCallReturns409()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "admin-1", "Operator", isAdmin: true);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var newEntry = new { provider = "Discord", providerSubjectId = "friend-1" };

        var first = await TestAuth.PostWithTokenAsync(client, "/api/admin/allowlist", newEntry, token);
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);

        var repeatToken = await TestAuth.GetAntiforgeryTokenAsync(client);
        var repeat = await TestAuth.PostWithTokenAsync(client, "/api/admin/allowlist", newEntry, repeatToken);
        Assert.Equal(HttpStatusCode.Conflict, repeat.StatusCode);
    }

    [Fact]
    public async Task AdminRemovesEntry_Returns204_ThenNotFoundOnRepeat()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "admin-2", "Operator2", isAdmin: true);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        await TestAuth.PostWithTokenAsync(client, "/api/admin/allowlist", new { provider = "Discord", providerSubjectId = "friend-2" }, token);

        var deleteToken = await TestAuth.GetAntiforgeryTokenAsync(client);
        var deleted = await TestAuth.DeleteWithTokenAsync(client, "/api/admin/allowlist/Discord/friend-2", deleteToken);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);

        var repeatToken = await TestAuth.GetAntiforgeryTokenAsync(client);
        var repeatDelete = await TestAuth.DeleteWithTokenAsync(client, "/api/admin/allowlist/Discord/friend-2", repeatToken);
        Assert.Equal(HttpStatusCode.NotFound, repeatDelete.StatusCode);
    }

    [Fact]
    public async Task NonAdmin_CallingAdminEndpoint_Returns403()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "regular-1", "JustAFriend", isAdmin: false);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var response = await TestAuth.PostWithTokenAsync(client, "/api/admin/allowlist",
            new { provider = "Discord", providerSubjectId = "friend-3" }, token);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }
}
