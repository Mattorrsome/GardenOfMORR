using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;
using static WFRP.Api.Tests.Characters.CharacterAdvancementEndpointsTests;

namespace WFRP.Api.Tests.Characters;

/// <summary>Undo a purchase, reset the current career, finish a career (advancement plan 2, Task 6). Career facts
/// from the real seed: Outlaw's scheme (WS/BS/Ag 10, Int 5, A 1, W 2); Vagabond skill group 0 is four Common
/// Knowledge specialisations (alternatives); Hardy gives +1 W.</summary>
[Collection(PostgresCollection.Name)]
public class CharacterUndoFinishTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    internal static Task<HttpResponseMessage> PostAsync(HttpClient client, string token, string path, object? body = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body ?? new { }) };
        request.Headers.Add("X-XSRF-TOKEN", token);
        return client.SendAsync(request);
    }

    private static JsonObject Body(HttpResponseMessage response) => JsonNode.Parse(response.Content.ReadAsStringAsync().Result)!.AsObject();

    private static async Task<string> CodeAsync(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString()!;

    /// <summary>Edits the saved row directly, for states no endpoint writes (wounds above max, a v3 row).</summary>
    private async Task PatchRowAsync(Guid id, Action<JsonObject> edit, int? schemaVersion = null)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var row = await db.Characters.SingleAsync(c => c.Id == id);
        var document = JsonNode.Parse(row.Document)!.AsObject();
        edit(document);
        row.Document = document.ToJsonString();
        row.SchemaVersion = schemaVersion ?? row.SchemaVersion;
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Undo_Characteristic_RefundsAndLowersAdvance()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "undo-ws", ValidCharacter("UndoWs"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" })).StatusCode);

        var response = await PostAsync(client, token, $"/api/characters/{id}/purchases/0/undo");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = Body(response);
        Assert.Equal(-100, body["xpCost"]!.GetValue<int>());
        var document = body["character"]!["document"]!;
        Assert.Null(document["advances"]!["WS"]);
        Assert.Null(document["careerHistory"]![0]!["advancesTaken"]!["WS"]);
        Assert.Equal(0, document["xp"]!["spent"]!.GetValue<int>());
        Assert.Empty(document["careerHistory"]![0]!["purchases"]!.AsArray());
    }

    [Theory]
    [InlineData("talent", "no-such-talent")]
    [InlineData("mastery", "no-such-skill")]
    [InlineData("characteristic", "luck")] // slug-shaped, so only the reference check catches it
    public async Task Save_PurchaseNamingAnUnknownTarget_Refused(string kind, string target)
    {
        var (client, token) = await AuthedClientAsync(fixture, $"bad-log-{kind}");
        var doc = ValidCharacter("BadLog");
        doc["careerHistory"]![0]!["purchases"] = new JsonArray(new JsonObject { ["kind"] = kind, ["target"] = target, ["spec"] = null, ["xp"] = 0 });

        var response = await PostAsync(client, token, "/api/characters", doc);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("unresolved_reference", error.GetProperty("code").GetString());
        Assert.Equal("careerHistory.purchases.target", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Undo_EarlierCareerPurchase_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "undo-earlier", ValidCharacter("UndoEarlier"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "vagabond" })).StatusCode);

        var response = await PostAsync(client, token, $"/api/characters/{id}/purchases/0/undo");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("purchase-not-found", await CodeAsync(response));
    }

    [Fact]
    public async Task UndoSkill_RemovesOnlyThatSpecialisation()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "undo-spec", ValidCharacter("UndoSpec"));
        foreach (var spec in new[] { "History", "Law" })
        {
            Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id,
                new { kind = "specialTraining", specialTrainingKind = "skill", skillSlug = "academic-knowledge", spec })).StatusCode);
        }

        var response = await PostAsync(client, token, $"/api/characters/{id}/purchases/1/undo");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var specs = Body(response)["character"]!["document"]!["skills"]!.AsArray()
            .Where(s => s!["skillSlug"]!.GetValue<string>() == "academic-knowledge").Select(s => s!["spec"]!.GetValue<string>());
        Assert.Equal(new[] { "History" }, specs); // undoing the second row proves it is matched by spec, not slug
    }

    [Fact]
    public async Task UndoHardy_AtFullWounds_ClampsWounds()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "undo-hardy", ValidCharacter("Hardy"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id,
            new { kind = "specialTraining", specialTrainingKind = "talent", talentSlug = "hardy" })).StatusCode);
        await PatchRowAsync(id, d => d["state"]!["wounds"] = 13);

        var response = await PostAsync(client, token, $"/api/characters/{id}/purchases/0/undo");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(12, Body(response)["character"]!["document"]!["state"]!["wounds"]!.GetValue<int>());
    }

    [Fact]
    public async Task Reset_StartingCareer_UnlocksCreation()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "reset-start", ValidCharacter("Reset"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" })).StatusCode);

        var response = await PostAsync(client, token, $"/api/characters/{id}/career/reset");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = Body(response);
        Assert.Equal(-200, body["xpCost"]!.GetValue<int>());
        Assert.False(body["advancement"]!["locked"]!.GetValue<bool>());
        Assert.Null(body["character"]!["document"]!["advances"]!["WS"]);
    }

    [Fact]
    public async Task Reset_NothingToUndo_Succeeds()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "reset-empty", ValidCharacter("Empty"));

        var response = await PostAsync(client, token, $"/api/characters/{id}/career/reset");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(0, Body(response)["xpCost"]!.GetValue<int>());
    }

    [Fact]
    public async Task Reset_MigratedNpc_UnlocksCreation()
    {
        var doc = ValidCharacter("OldNpc", advances: new JsonObject { ["WS"] = 10, ["Int"] = 5 });
        doc["kind"] = "npc";
        var (id, client, token) = await CreateCharacterAsync(fixture, "reset-npc", doc);
        await PatchRowAsync(id, d =>
        {
            d["schemaVersion"] = 3;
            d["careerHistory"]![0]!.AsObject().Remove("purchases");
        }, schemaVersion: 3);

        var before = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/advancement");
        var response = await PostAsync(client, token, $"/api/characters/{id}/career/reset");

        Assert.True(before.GetProperty("locked").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = Body(response);
        Assert.False(body["advancement"]!["locked"]!.GetValue<bool>());
        Assert.Null(body["character"]!["document"]!["advances"]!["WS"]);
        Assert.Equal(5, body["character"]!["document"]!["advances"]!["Int"]!.GetValue<int>()); // the Free Advance stays
    }

    [Fact]
    public async Task Finish_BuysEverythingInOneRequest_LogsEach()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "finish-all", ValidCharacter("Finish"));
        var quote = (await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/advancement")).GetProperty("finish");

        var response = await PostAsync(client, token, $"/api/characters/{id}/career/finish", new { picks = new { } });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = Body(response);
        Assert.Equal(quote.GetProperty("xp").GetInt32(), body["xpCost"]!.GetValue<int>());
        var document = body["character"]!["document"]!;
        Assert.Equal(quote.GetProperty("xp").GetInt32(), document["xp"]!["spent"]!.GetValue<int>());
        Assert.Equal(quote.GetProperty("advances").GetInt32(), document["careerHistory"]![0]!["purchases"]!.AsArray().Count);
        Assert.Equal(10, document["advances"]!["WS"]!.GetValue<int>());
        Assert.True(body["advancement"]!["completed"]!.GetValue<bool>());
    }

    [Fact]
    public async Task Finish_ShortOfXp_BuysNothing()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "finish-poor", ValidCharacter("Poor", xpTotal: 100));
        var before = (await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}")).GetProperty("document").GetRawText();

        var response = await PostAsync(client, token, $"/api/characters/{id}/career/finish");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("insufficient-xp", await CodeAsync(response));
        var after = (await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}")).GetProperty("document").GetRawText();
        Assert.Equal(before, after);
    }

    [Fact]
    public async Task Finish_MissingPick_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "finish-pick", ValidCharacter("Pick"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "vagabond" })).StatusCode);

        var response = await PostAsync(client, token, $"/api/characters/{id}/career/finish");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("finish-pick-missing", error.GetProperty("code").GetString());
        Assert.Equal("skill:0", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Finish_CreationChoicesOpen_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "finish-open", BareCharacter("Open"));

        var response = await PostAsync(client, token, $"/api/characters/{id}/career/finish");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("creation-choices-open", await CodeAsync(response));
    }
}
