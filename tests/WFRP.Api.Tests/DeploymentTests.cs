using System.Net;
using System.Web;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Mvc.Testing.Handlers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;

namespace WFRP.Api.Tests;

/// <summary>
/// Story 28: the two production defects tests could not see without a TLS-terminating proxy and a
/// container restart. A second <see cref="ApiFactory"/> over the same Postgres stands in for the
/// restart; the shared <see cref="CookieContainer"/> is the browser that outlives it.
/// </summary>
[Collection(PostgresCollection.Name)]
public class DeploymentTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();
    public Task DisposeAsync() => Task.CompletedTask;

    [Theory]
    [InlineData("google", "/signin-google")]
    [InlineData("discord", "/signin-discord")]
    public async Task Challenge_BehindTlsProxy_SendsHttpsRedirectUri(string provider, string callbackPath)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var request = new HttpRequestMessage(HttpMethod.Get, $"/api/auth/login/{provider}");
        request.Headers.Add("X-Forwarded-Proto", "https");

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        var redirectUri = HttpUtility.ParseQueryString(response.Headers.Location!.Query)["redirect_uri"];
        Assert.Equal($"https://localhost{callbackPath}", redirectUri);
    }

    [Fact]
    public async Task SessionCookie_SurvivesRestart()
    {
        var browser = new CookieContainer();
        await using (var before = new ApiFactory(fixture.ConnectionString))
        {
            using var scope = before.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await TestAuth.CompleteFirstLoginAsync(Client(before, browser), db, "Google", "restart-1", "Survivor");
        }

        await using var after = new ApiFactory(fixture.ConnectionString);
        var response = await Client(after, browser).GetAsync("/api/auth/me");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        // The key ring lives in Postgres, not the host's file system: without this a dev machine or
        // CI runner with a writable home directory would pass the restart above for the wrong reason.
        Assert.True(await DataProtectionKeyCountAsync() > 0);
    }

    [Fact]
    public async Task AntiforgeryToken_SurvivesRestart()
    {
        var browser = new CookieContainer();
        string token;
        await using (var before = new ApiFactory(fixture.ConnectionString))
        {
            using var scope = before.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var client = Client(before, browser);
            await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "restart-2", "Survivor2");
            token = await TestAuth.GetAntiforgeryTokenAsync(client);
        }

        await using var after = new ApiFactory(fixture.ConnectionString);
        var response = await TestAuth.PostWithTokenAsync(Client(after, browser), "/api/auth/logout", new { }, token);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.True(await DataProtectionKeyCountAsync() > 0);
    }

    private static HttpClient Client(ApiFactory factory, CookieContainer browser) =>
        factory.CreateDefaultClient(new Uri("https://localhost"), new CookieContainerHandler(browser));

    private async Task<int> DataProtectionKeyCountAsync()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(fixture.ConnectionString).Options;
        await using var db = new AppDbContext(options);
        return await db.Database
            .SqlQueryRaw<int>("SELECT count(*)::int AS \"Value\" FROM \"DataProtectionKeys\"")
            .SingleAsync();
    }
}
