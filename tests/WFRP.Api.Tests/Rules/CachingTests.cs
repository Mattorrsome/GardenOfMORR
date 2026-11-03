using System.Net;
using System.Net.Http.Headers;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class CachingTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task RepeatRequests_WithinOneDeployment_CarryTheSameStrongETag()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var first = await client.GetAsync("/api/skills");
        var second = await client.GetAsync("/api/skills");

        Assert.NotNull(first.Headers.ETag);
        Assert.False(first.Headers.ETag!.IsWeak);
        Assert.Equal(first.Headers.ETag, second.Headers.ETag);
        Assert.True(first.Headers.CacheControl!.Public);
        // Revalidate every time: the ETag makes an unchanged response a cheap 304, and a new
        // deployment is seen at once instead of a year later.
        Assert.True(first.Headers.CacheControl.NoCache);
        Assert.Null(first.Headers.CacheControl.MaxAge);
    }

    [Fact]
    public void WithoutAConfiguredBuildId_EveryCompileIsANewIdentity()
    {
        var identity = new WFRP.Api.Caching.BuildIdentity(new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build());

        Assert.Equal(typeof(WFRP.Api.Caching.BuildIdentity).Assembly.ManifestModule.ModuleVersionId.ToString(), identity.Value);
    }

    [Fact]
    public async Task ADifferentBookFilter_IsADifferentETag()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var all = await client.GetAsync("/api/skills");
        var core = await client.GetAsync("/api/skills?books=WFRPCore");

        Assert.NotEqual(all.Headers.ETag, core.Headers.ETag);
    }

    [Fact]
    public async Task ANewDeployment_ChangesEveryETag()
    {
        await using var before = new ApiFactory(fixture.ConnectionString, buildId: "build-a");
        await using var after = new ApiFactory(fixture.ConnectionString, buildId: "build-b");

        var first = await before.CreateClient().GetAsync("/api/skills");
        var second = await after.CreateClient().GetAsync("/api/skills");

        Assert.NotEqual(first.Headers.ETag, second.Headers.ETag);
    }

    [Fact]
    public async Task AMatchingIfNoneMatch_Gets304()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var first = await client.GetAsync("/api/skills");

        var conditional = new HttpRequestMessage(HttpMethod.Get, "/api/skills");
        conditional.Headers.IfNoneMatch.Add(first.Headers.ETag!);
        var second = await client.SendAsync(conditional);

        Assert.Equal(HttpStatusCode.NotModified, second.StatusCode);
    }
}
