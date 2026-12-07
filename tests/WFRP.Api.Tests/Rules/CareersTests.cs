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

    [Fact]
    public async Task CareerDetail_RaceRestriction_IsAListOfRaceSlugs_NotAJsonString()
    {
        // The career's own entry limit (2026-11-17): Ghost Strider's note admits only Elves.
        var career = await GetAsync("/api/careers/ghost-strider");

        var races = career.GetProperty("raceRestriction");
        Assert.Equal(JsonValueKind.Array, races.ValueKind);
        Assert.Equal(["wood-elf"], races.EnumerateArray().Select(r => r.GetString()).ToList());
    }

    [Fact]
    public async Task GetCareer_Mercenary_TrappingsCarryLinkedItems()
    {
        var career = await GetAsync("/api/careers/mercenary");

        var options = career.GetProperty("trappings").EnumerateArray()
            .SelectMany(g => g.GetProperty("options").EnumerateArray()).ToList();
        var crossbow = options.Single(o => o.GetProperty("text").GetString() == "Crossbow (10 Bolts)");
        var item = Assert.Single(crossbow.GetProperty("items").EnumerateArray());
        Assert.Equal("weapon", item.GetProperty("kind").GetString());
        Assert.Equal("crossbow", item.GetProperty("slug").GetString());
        Assert.Equal("Crossbow", item.GetProperty("name").GetString());
        Assert.Equal(1, item.GetProperty("quantity").GetInt32());
        Assert.Equal("Common", item.GetProperty("craftsmanship").GetString());
        Assert.Equal("10 Bolts", crossbow.GetProperty("remainder").GetString());

        var draught = options.Single(o => o.GetProperty("text").GetString() == "Healing Draught");
        Assert.Empty(draught.GetProperty("items").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, draught.GetProperty("remainder").ValueKind);
    }

    [Fact]
    public async Task CareerDetail_RaceRestriction_IsNullWhereTheNoteLimitsNoRace()
    {
        // Table 2-5's starting-career dashes (Agitator: no Wood Elves) never limit entry (2026-11-17).
        var career = await GetAsync("/api/careers/agitator");

        Assert.Equal(JsonValueKind.Null, career.GetProperty("raceRestriction").ValueKind);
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
    public async Task CareerGraph_EveryNodeCarriesItsDescription_ForThePicker()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateClient();
        var graph = await client.GetFromJsonAsync<JsonElement>("/api/careers/graph");

        var outlaw = graph.GetProperty("nodes").EnumerateArray().Single(n => n.GetProperty("slug").GetString() == "outlaw");
        var detail = await client.GetFromJsonAsync<JsonElement>("/api/careers/outlaw");
        Assert.Equal(detail.GetProperty("description").GetString(), outlaw.GetProperty("description").GetString());
        Assert.NotEmpty(outlaw.GetProperty("description").GetString()!);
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
    public async Task CareerDetail_SkillAndTalentOptions_CarryDescriptions()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var agitator = await client.GetFromJsonAsync<JsonElement>("/api/careers/agitator");

        var skills = agitator.GetProperty("skills").EnumerateArray()
            .SelectMany(g => g.GetProperty("options").EnumerateArray()).ToList();
        Assert.NotEmpty(skills);
        Assert.All(skills, s => Assert.False(string.IsNullOrWhiteSpace(s.GetProperty("description").GetString())));

        var talents = agitator.GetProperty("talents").EnumerateArray()
            .SelectMany(g => g.GetProperty("options").EnumerateArray())
            .Where(o => o.GetProperty("talent").ValueKind != JsonValueKind.Null).ToList();
        Assert.NotEmpty(talents);
        Assert.All(talents, o => Assert.False(string.IsNullOrWhiteSpace(o.GetProperty("talent").GetProperty("description").GetString())));

        var (careers, _) = await BookFilterTests.ListAsync(client, "/api/careers");
        var froms = new List<JsonElement>();
        foreach (var slug in careers.Select(c => c.GetProperty("slug").GetString()!))
        {
            var career = await client.GetFromJsonAsync<JsonElement>($"/api/careers/{slug}");
            froms.AddRange(career.GetProperty("talents").EnumerateArray()
                .SelectMany(g => g.GetProperty("options").EnumerateArray())
                .SelectMany(o => o.GetProperty("from").EnumerateArray()));
        }
        Assert.NotEmpty(froms);
        Assert.All(froms, f => Assert.False(string.IsNullOrWhiteSpace(f.GetProperty("description").GetString())));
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

    [Fact]
    public async Task CareerPath_OneExitApart_ListsBothCareersWithNamesAndTypes()
    {
        var body = await GetAsync("/api/careers/path?from=peasant&to=bone-picker");

        Assert.Equal("Peasant", body.GetProperty("from").GetProperty("name").GetString());
        Assert.Equal("Bone Picker", body.GetProperty("to").GetProperty("name").GetString());
        var path = body.GetProperty("path").EnumerateArray().ToList();
        Assert.Equal(["peasant", "bone-picker"], path.Select(p => p.GetProperty("slug").GetString()));
        Assert.Equal("Bone Picker", path[1].GetProperty("name").GetString());
        Assert.Equal("Basic", path[0].GetProperty("type").GetString());
        Assert.False(body.GetProperty("booksExplicitlyEmpty").GetBoolean());
    }

    [Fact]
    public async Task CareerPath_TiedPair_ReturnsTheOrdinalBfsRouteEveryTime()
    {
        string[] expected = ["rat-catcher", "shieldbreaker", "sergeant", "judicial-champion", "witch-hunter"];

        for (var i = 0; i < 2; i++)
        {
            var body = await GetAsync("/api/careers/path?from=rat-catcher&to=witch-hunter");
            Assert.Equal(expected, body.GetProperty("path").EnumerateArray().Select(p => p.GetProperty("slug").GetString()));
        }
    }

    [Theory]
    [InlineData("daemon-slayer", "soldier")]
    [InlineData("outlaw", "peasant")]
    public async Task CareerPath_NoRoute_IsOkWithANullPath(string from, string to)
    {
        var body = await GetAsync($"/api/careers/path?from={from}&to={to}");

        Assert.Equal(JsonValueKind.Null, body.GetProperty("path").ValueKind);
        Assert.Equal(from, body.GetProperty("from").GetProperty("slug").GetString());
        Assert.Equal(to, body.GetProperty("to").GetProperty("slug").GetString());
    }

    [Fact]
    public async Task CareerPath_SameCareer_IsTheOneElementPath()
    {
        var body = await GetAsync("/api/careers/path?from=outlaw&to=outlaw");

        Assert.Equal(["outlaw"], body.GetProperty("path").EnumerateArray().Select(p => p.GetProperty("slug").GetString()));
    }

    [Theory]
    [InlineData("/api/careers/path?from=nope&to=soldier", HttpStatusCode.NotFound, "career_not_found", "from")]
    [InlineData("/api/careers/path?from=soldier&to=nope", HttpStatusCode.NotFound, "career_not_found", "to")]
    [InlineData("/api/careers/path?from=soldier&to=outlaw&books=NOPE", HttpStatusCode.NotFound, "career_not_found", "from")]
    [InlineData("/api/careers/path?from=soldier", HttpStatusCode.BadRequest, "parameter_required", "to")]
    [InlineData("/api/careers/path?to=soldier", HttpStatusCode.BadRequest, "parameter_required", "from")]
    public async Task CareerPath_BadEndpoint_IsTheErrorEnvelope(string route, HttpStatusCode status, string code, string field)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync(route);

        Assert.Equal(status, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(code, body.GetProperty("code").GetString());
        Assert.Equal(field, body.GetProperty("field").GetString());
    }

    [Fact]
    public async Task CareerPath_BooksExplicitlyEmpty_SaysSoInsteadOfNoPath()
    {
        var body = await GetAsync("/api/careers/path?from=outlaw&to=soldier&books=");

        Assert.True(body.GetProperty("booksExplicitlyEmpty").GetBoolean());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("path").ValueKind);
    }

    [Fact]
    public async Task CareerDetail_EntriesAndExits_CarryNames_OrderedByName()
    {
        var outlaw = await GetAsync("/api/careers/outlaw");

        var exits = outlaw.GetProperty("exits").EnumerateArray().ToList();
        var entries = outlaw.GetProperty("entries").EnumerateArray().ToList();
        Assert.Contains(exits, e => e.GetProperty("slug").GetString() == "thief" && e.GetProperty("name").GetString() == "Thief");
        Assert.Contains(entries, e => e.GetProperty("slug").GetString() == "peasant" && e.GetProperty("name").GetString() == "Peasant");
        Assert.Equal(15, entries.Count);
        var names = entries.Select(e => e.GetProperty("name").GetString()!).ToList();
        Assert.Equal(names.Order(StringComparer.Ordinal), names);

        Assert.Empty((await GetAsync("/api/careers/peasant")).GetProperty("entries").EnumerateArray());
        Assert.Empty((await GetAsync("/api/careers/daemon-slayer")).GetProperty("exits").EnumerateArray());
    }

    private async Task<JsonElement> GetAsync(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync(route);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
}
