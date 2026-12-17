using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;
using static WFRP.Api.Tests.Encounters.EncounterEndpointsTests;

namespace WFRP.Api.Tests.Encounters;

/// <summary>Encounter run screen: the batch add-combatants route, duplicate-PC refusal and continuing copy numbers.</summary>
[Collection(PostgresCollection.Name)]
public class EncounterBatchAddTests(PostgresFixture fixture) : IAsyncLifetime
{
    private ApiFactory _factory = null!;

    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _factory = new ApiFactory(fixture.ConnectionString);
    }

    public async Task DisposeAsync() => await _factory.DisposeAsync();

    [Fact]
    public async Task Batch_MixedCharacterNpcAndBestiary_AddsAllInOrder()
    {
        var (client, ids) = await SignInWithCharactersAsync("batch-mixed", Character("Hero"), Character("Villain", kind: "npc"));
        var id = await CreateEncounter(client);

        var doc = (await Batch(client, id, CharacterItem(ids[0]), CharacterItem(ids[1]), BanditItem(3))).GetProperty("document");

        Assert.Equal(["c1", "c2", "c3", "c4", "c5"], Slots(doc).Select(c => c.GetProperty("id").GetString()));
        Assert.Equal(["Hero", "Villain", "Bandit #1", "Bandit #2", "Bandit #3"], Labels(doc));
        Assert.All(Slots(doc), c => Assert.Equal(JsonValueKind.Null, c.GetProperty("initiative").ValueKind));
        Assert.All(Slots(doc).Skip(2), c => Assert.Equal(12, c.GetProperty("wounds").GetProperty("max").GetInt32()));
    }

    [Fact]
    public async Task Batch_ResolutionsAreAllResolved()
    {
        var (client, ids) = await SignInWithCharactersAsync("batch-res", Character("Hero"));
        var id = await CreateEncounter(client);

        var body = await Batch(client, id, CharacterItem(ids[0]), BanditItem(2));

        Assert.All(body.GetProperty("resolutions").EnumerateObject(), r => Assert.Equal("resolved", r.Value.GetProperty("status").GetString()));
    }

    [Fact]
    public async Task Batch_OneBadItem_Is400NamingItsIndex_NothingSaved()
    {
        var client = await SignInAsync("batch-bad");
        var id = await CreateEncounter(client);

        var error = await BatchError(client, id, BanditItem(1), new { @ref = new { type = "statblock", slug = "no-such-beast" } });

        Assert.Equal("unresolved_reference", error.GetProperty("code").GetString());
        Assert.Equal("items[1].ref", error.GetProperty("field").GetString());
        Assert.Empty(Slots((await Get(client, $"/api/encounters/{id}")).GetProperty("document")));
    }

    [Fact]
    public async Task Batch_ForeignCharacter_Is400Unresolved()
    {
        var (_, otherIds) = await SignInWithCharactersAsync("batch-foreign-owner", Character("Hero"));
        var client = await SignInAsync("batch-foreign");
        var id = await CreateEncounter(client);

        var error = await BatchError(client, id, CharacterItem(otherIds[0]));

        Assert.Equal("unresolved_reference", error.GetProperty("code").GetString());
        Assert.Equal("items[0].ref", error.GetProperty("field").GetString());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(21)]
    public async Task Batch_CountOutsideOneToTwenty_Is400(int count)
    {
        var client = await SignInAsync("batch-count" + count);
        var id = await CreateEncounter(client);

        var error = await BatchError(client, id, BanditItem(count));

        Assert.Equal("invalid_count", error.GetProperty("code").GetString());
        Assert.Equal("items[0].count", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Batch_ManualItem_Is400InvalidReference()
    {
        var client = await SignInAsync("batch-manual");
        var id = await CreateEncounter(client);

        var error = await BatchError(client, id, new { @ref = new { type = "manual" }, label = "GM", initiative = 10 });

        Assert.Equal("invalid_reference", error.GetProperty("code").GetString());
        Assert.Equal("items[0].ref", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Batch_EmptyOrOverFifty_Is400InvalidBatch()
    {
        var client = await SignInAsync("batch-size");
        var id = await CreateEncounter(client);

        foreach (var items in new[] { Array.Empty<object>(), Enumerable.Repeat<object>(BanditItem(1), 51).ToArray() })
        {
            var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants/batch", new { items }, HttpStatusCode.BadRequest);
            Assert.Equal("invalid_batch", error.GetProperty("code").GetString());
            Assert.Equal("items", error.GetProperty("field").GetString());
        }
    }

    [Fact]
    public async Task Batch_PcAlreadyInEncounter_Is400AlreadyInEncounter()
    {
        var (client, ids) = await SignInWithCharactersAsync("batch-pc-dup", Character("Hero"));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, CharacterItem(ids[0]));

        var error = await BatchError(client, id, BanditItem(1), CharacterItem(ids[0]));

        Assert.Equal("already_in_encounter", error.GetProperty("code").GetString());
        Assert.Equal("items[1].ref", error.GetProperty("field").GetString());
        Assert.Single(Slots((await Get(client, $"/api/encounters/{id}")).GetProperty("document")));
    }

    [Fact]
    public async Task Batch_PcWithCountAboveOne_Is400InvalidCount()
    {
        var (client, ids) = await SignInWithCharactersAsync("batch-pc-count", Character("Hero"));
        var id = await CreateEncounter(client);

        var error = await BatchError(client, id, new { @ref = new { type = "character", id = ids[0] }, count = 2 });

        Assert.Equal("invalid_count", error.GetProperty("code").GetString());
        Assert.Equal("items[0].count", error.GetProperty("field").GetString());
        Assert.Empty(Slots((await Get(client, $"/api/encounters/{id}")).GetProperty("document")));
    }

    [Fact]
    public async Task Batch_SamePcTwice_Is400AlreadyInEncounter()
    {
        var (client, ids) = await SignInWithCharactersAsync("batch-pc-twice", Character("Hero"));
        var id = await CreateEncounter(client);

        var error = await BatchError(client, id, CharacterItem(ids[0]), CharacterItem(ids[0]));

        Assert.Equal("already_in_encounter", error.GetProperty("code").GetString());
        Assert.Equal("items[1].ref", error.GetProperty("field").GetString());
        Assert.Empty(Slots((await Get(client, $"/api/encounters/{id}")).GetProperty("document")));
    }

    [Fact]
    public async Task Batch_NpcAlreadyInEncounter_IsAddedAgain()
    {
        var (client, ids) = await SignInWithCharactersAsync("batch-npc-dup", Character("Villain", kind: "npc"));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, CharacterItem(ids[0]));

        var doc = (await Batch(client, id, CharacterItem(ids[0]))).GetProperty("document");

        Assert.Equal(["Villain #1", "Villain #2"], Labels(doc));
    }

    [Fact]
    public async Task Batch_CopiesContinueTheNumbers()
    {
        var client = await SignInAsync("batch-numbers");
        var id = await CreateEncounter(client);
        await Batch(client, id, BanditItem(2));

        var doc = (await Batch(client, id, BanditItem(2))).GetProperty("document");

        Assert.Equal(["Bandit #1", "Bandit #2", "Bandit #3", "Bandit #4"], Labels(doc));
    }

    [Fact]
    public async Task Add_SingleRoute_CopiesContinueTheNumbers_AndPcRefused()
    {
        var (client, ids) = await SignInWithCharactersAsync("single-numbers", Character("Hero"));
        var id = await CreateEncounter(client);

        await AddCombatant(client, id, BanditItem(1));
        var doc = (await AddCombatant(client, id, BanditItem(1))).GetProperty("document");
        Assert.Equal(["Bandit #1", "Bandit #2"], Labels(doc));

        await AddCombatant(client, id, CharacterItem(ids[0]));
        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants", CharacterItem(ids[0]), HttpStatusCode.BadRequest);
        Assert.Equal("already_in_encounter", error.GetProperty("code").GetString());
        Assert.Equal("ref", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Batch_OtherUsersEncounter_Is404()
    {
        var owner = await SignInAsync("batch-owner");
        var id = await CreateEncounter(owner);
        var other = await SignInAsync("batch-intruder");

        var error = await SendError(other, HttpMethod.Post, $"/api/encounters/{id}/combatants/batch", new { items = new[] { BanditItem(1) } }, HttpStatusCode.NotFound);

        Assert.Equal("encounter_not_found", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Batch_WithoutAntiforgeryToken_Returns400_AndPersistsNothing()
    {
        var client = await SignInAsync("batch-noaf");
        var id = await CreateEncounter(client);

        var response = await client.PostAsJsonAsync($"/api/encounters/{id}/combatants/batch", new { items = new[] { BanditItem(1) } });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(Slots((await Get(client, $"/api/encounters/{id}")).GetProperty("document")));
    }

    // ---- plumbing ---------------------------------------------------------------------------------

    private static object BanditItem(int count) => new { @ref = new { type = "statblock", slug = "bandit" }, count };

    private static object CharacterItem(Guid id) => new { @ref = new { type = "character", id } };

    private static Task<JsonElement> Batch(HttpClient client, Guid id, params object[] items) =>
        SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/combatants/batch", new { items });

    private static Task<JsonElement> BatchError(HttpClient client, Guid id, params object[] items) =>
        SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants/batch", new { items }, HttpStatusCode.BadRequest);

    private static JsonElement[] Slots(JsonElement doc) => [.. doc.GetProperty("combatants").EnumerateArray()];

    private static string?[] Labels(JsonElement doc) => [.. Slots(doc).Select(c => c.GetProperty("label").GetString())];

    private async Task<HttpClient> SignInAsync(string key)
    {
        var client = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false,
        });
        using var scope = _factory.Services.CreateScope();
        await TestAuth.CompleteFirstLoginAsync(client, scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Google", key, key);
        return client;
    }

    private async Task<(HttpClient Client, Guid[] Ids)> SignInWithCharactersAsync(string key, params JsonObject[] documents)
    {
        var client = await SignInAsync(key);
        var ids = new List<Guid>();
        foreach (var document in documents)
        {
            ids.Add((await SendOk(client, HttpMethod.Post, "/api/characters", document, HttpStatusCode.Created)).GetProperty("id").GetGuid());
        }

        return (client, [.. ids]);
    }
}
