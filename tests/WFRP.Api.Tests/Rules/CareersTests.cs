using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class CareersTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task CareerDetail_GroupsAlternativesByGroupIndex_AndResolvesNothing()
    {
        var career = await GetAsync("/api/careers/agitator");

        var groups = career.GetProperty("skills").EnumerateArray().ToList();
        Assert.NotEmpty(groups);

        // Rows sharing a GroupIndex are alternatives; a single-option group is mandatory. The API
        // projects the shape and never picks one — resolution is AD-16's, in WFRP.Rules.
        Assert.Contains(groups, g => g.GetProperty("options").GetArrayLength() > 1);
        Assert.Equal(
            groups.Select(g => g.GetProperty("groupIndex").GetInt32()).Order().ToList(),
            groups.Select(g => g.GetProperty("groupIndex").GetInt32()).ToList());
        Assert.All(groups, g => Assert.NotEqual(0, g.GetProperty("options").GetArrayLength()));
    }

    [Theory]
    [InlineData("Basic")]
    [InlineData("Advanced")]
    public async Task TypeFilter_NarrowsToExactlyThatType(string type)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();
        var (careers, _) = await BookFilterTests.ListAsync(client, $"/api/careers?type={type}");

        Assert.NotEmpty(careers);
        Assert.All(careers, c => Assert.Equal(type, c.GetProperty("type").GetString()));
    }

    [Fact]
    public async Task TypeFilter_TreatsLikeWildcardsAsLiteralCharacters()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        // A LIKE-semantics bug would let '%' match every row instead of zero.
        var (careers, _) = await BookFilterTests.ListAsync(client, "/api/careers?type=%");

        Assert.Empty(careers);
    }

    [Fact]
    public async Task FreeTextSearch_TreatsALiteralPercentAsALiteralCharacter_NotAWildcard()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        // Unescaped, a bare '%' becomes the pattern '%%%' and matches every name. Escaped, it
        // requires a literal '%' character in the name — which no career has.
        var (careers, _) = await BookFilterTests.ListAsync(client, "/api/careers?q=%25");

        Assert.Empty(careers);
    }

    [Fact]
    public async Task CareerNote_IsReturnedVerbatimAlongsideTheExtractedColumns()
    {
        var flagellant = await GetAsync("/api/careers/flagellant");

        Assert.True(flagellant.GetProperty("requiresInsanity").GetBoolean());
        Assert.Contains("insanity", flagellant.GetProperty("note").GetString()!, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CareerGraph_ReturnsNodesAndEdges_AndEveryEdgeLandsOnANode()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var graph = await factory.CreateClient().GetFromJsonAsync<JsonElement>("/api/careers/graph");

        var slugs = graph.GetProperty("nodes").EnumerateArray()
            .Select(n => n.GetProperty("slug").GetString()!).ToHashSet(StringComparer.Ordinal);
        var edges = graph.GetProperty("edges").EnumerateArray().ToList();

        Assert.NotEmpty(slugs);
        Assert.NotEmpty(edges);
        Assert.All(edges, e =>
        {
            Assert.Contains(e.GetProperty("from").GetString()!, slugs);
            Assert.Contains(e.GetProperty("to").GetString()!, slugs);
        });
    }

    [Fact]
    public async Task CareerGraph_DropsEveryEdgeWhoseCareersTheBookFilterHides()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var graph = await factory.CreateClient().GetFromJsonAsync<JsonElement>("/api/careers/graph?books=");

        Assert.Empty(graph.GetProperty("nodes").EnumerateArray());
        Assert.Empty(graph.GetProperty("edges").EnumerateArray());
        Assert.True(graph.GetProperty("booksExplicitlyEmpty").GetBoolean());
    }

    [Fact]
    public async Task CareerTalentOption_HasExactlyOneOfItsThreeShapesPopulated()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (careers, _) = await BookFilterTests.ListAsync(client, "/api/careers");

        var sawAnOption = false;
        foreach (var slug in careers.Select(c => c.GetProperty("slug").GetString()!))
        {
            var career = await client.GetFromJsonAsync<JsonElement>($"/api/careers/{slug}");
            foreach (var group in career.GetProperty("talents").EnumerateArray())
            {
                foreach (var option in group.GetProperty("options").EnumerateArray())
                {
                    sawAnOption = true;
                    var hasTalent = option.GetProperty("talent").ValueKind != JsonValueKind.Null;
                    var hasWildcard = option.GetProperty("wildcardFamily").ValueKind != JsonValueKind.Null;
                    var hasChooseN = option.GetProperty("chooseN").ValueKind != JsonValueKind.Null;

                    var populatedShapes = new[] { hasTalent, hasWildcard, hasChooseN }.Count(x => x);
                    Assert.True(populatedShapes == 1,
                        $"{slug}: expected exactly one shape populated, got {populatedShapes} ({option})");
                }
            }
        }

        Assert.True(sawAnOption, "no career carried a talent option — the assertion proved nothing");
    }

    [Fact]
    public async Task CareerGraph_UnderAPartialFilter_KeepsOnlyEdgesWithBothCareersVisible()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        var unfilteredGraph = await client.GetFromJsonAsync<JsonElement>("/api/careers/graph");
        var (careers, _) = await BookFilterTests.ListAsync(client, "/api/careers");
        var bookBySlug = careers.ToDictionary(
            c => c.GetProperty("slug").GetString()!, c => c.GetProperty("book").GetString()!);

        var edges = unfilteredGraph.GetProperty("edges").EnumerateArray()
            .Select(e => (From: e.GetProperty("from").GetString()!, To: e.GetProperty("to").GetString()!))
            .ToList();

        // A partial filter — every other case (unfiltered, fully empty) is covered by
        // CareerGraph_ReturnsNodesAndEdges_AndEveryEdgeLandsOnANode and
        // CareerGraph_DropsEveryEdgeWhoseCareersTheBookFilterHides — is the only shape that can
        // distinguish a correct `&&` from a leaky `||` on the two-sided visibility check.
        var partiallyVisibleBook = bookBySlug.Values.Distinct()
            .FirstOrDefault(book => edges.Any(e =>
                (bookBySlug[e.From] == book) != (bookBySlug[e.To] == book)));

        if (partiallyVisibleBook is null)
        {
            return; // No cross-book edge in the corpus today — nothing to distinguish.
        }

        var filteredGraph = await client.GetFromJsonAsync<JsonElement>($"/api/careers/graph?books={partiallyVisibleBook}");
        var filteredEdges = filteredGraph.GetProperty("edges").EnumerateArray()
            .Select(e => (From: e.GetProperty("from").GetString()!, To: e.GetProperty("to").GetString()!))
            .ToHashSet();

        foreach (var edge in edges)
        {
            var bothVisible = bookBySlug[edge.From] == partiallyVisibleBook
                && bookBySlug[edge.To] == partiallyVisibleBook;
            Assert.Equal(bothVisible, filteredEdges.Contains(edge));
        }
    }

    [Fact]
    public async Task UnknownCareer_Is404WithTheErrorEnvelope()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync("/api/careers/no-such-career");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("career_not_found", body.GetProperty("code").GetString());
        Assert.Contains("no-such-career", body.GetProperty("message").GetString());

        // A refusal is not the immutable artifact; it must not be cached alongside it for a year.
        Assert.Null(response.Headers.ETag);
        Assert.Null(response.Headers.CacheControl);
    }

    private async Task<JsonElement> GetAsync(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync(route);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
}
