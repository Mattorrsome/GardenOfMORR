using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;
using static WFRP.Api.Tests.Characters.CharacterAdvancementEndpointsTests;

namespace WFRP.Api.Tests.Characters;

/// <summary>The creation lock on a plain save (advancement plan 2, Task 7): once a character has a logged purchase,
/// a pre-v4 paid spend or a second career, PUT may not change its creation fields.</summary>
[Collection(PostgresCollection.Name)]
public class CharacterLockTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    private static Task<HttpResponseMessage> PutRawAsync(HttpClient client, string token, Guid id, string json)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, $"/api/characters/{id}")
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        return client.SendAsync(request);
    }

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, string token, Guid id, JsonObject document) =>
        PutRawAsync(client, token, id, document.ToJsonString());

    private static async Task<JsonObject> DocumentAsync(HttpClient client, Guid id) =>
        JsonNode.Parse((await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}")).GetProperty("document").GetRawText())!.AsObject();

    private static async Task<JsonElement> ErrorAsync(HttpResponseMessage response) =>
        await response.Content.ReadFromJsonAsync<JsonElement>();

    /// <summary>An Outlaw with one logged purchase (WS +5), so locked.</summary>
    private async Task<(Guid Id, HttpClient Client, string Token)> LockedAsync(string subject)
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, subject, ValidCharacter(subject));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" })).StatusCode);
        return (id, client, token);
    }

    [Fact]
    public async Task Put_Locked_ChangedBaseCharacteristics_Refused()
    {
        var (id, client, token) = await LockedAsync("lock-base");
        var document = await DocumentAsync(client, id);
        document["baseCharacteristics"]!["WS"] = 40;

        var response = await PutAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await ErrorAsync(response);
        Assert.Equal("creation-locked", error.GetProperty("code").GetString());
        Assert.Equal("baseCharacteristics", error.GetProperty("field").GetString());
        Assert.Equal("Creation steps are locked while purchases exist. Reset Outlaw to unlock.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Put_Locked_ChangedSkills_Refused()
    {
        var (id, client, token) = await LockedAsync("lock-skills");
        var document = await DocumentAsync(client, id);
        document["skills"]!.AsArray().RemoveAt(0);

        var response = await PutAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await ErrorAsync(response);
        Assert.Equal("creation-locked", error.GetProperty("code").GetString());
        Assert.Equal("skills", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Put_Locked_NameNotesEquipmentTextTrappingsXpTotal_Accepted()
    {
        var (id, client, token) = await LockedAsync("lock-free");
        var document = await DocumentAsync(client, id);
        document["name"] = "Renamed";
        document["notes"] = "Owes Hans a crown.";
        document["equipment"]!["trappings"]!.AsArray().Add(new JsonObject { ["trappingSlug"] = "rags", ["quantity"] = 1 });
        document["equipment"]!["money"]!["gc"] = 3;
        document["xp"]!["total"] = 1200;

        var response = await PutAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var saved = await DocumentAsync(client, id);
        Assert.Equal("Renamed", saved["name"]!.GetValue<string>());
        Assert.Equal(1200, saved["xp"]!["total"]!.GetValue<int>());
    }

    [Fact]
    public async Task Put_Locked_ReorderedKeysOnly_Accepted()
    {
        var (id, client, token) = await LockedAsync("lock-order");
        var document = await DocumentAsync(client, id);
        static JsonNode? Reversed(JsonNode? node) => node switch
        {
            JsonObject o => new JsonObject(o.Reverse().Select(p => KeyValuePair.Create(p.Key, Reversed(p.Value)))),
            JsonArray a => new JsonArray([.. a.Select(Reversed)]),
            _ => node?.DeepClone(),
        };

        var response = await PutRawAsync(client, token, id, Reversed(document)!.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Put_Locked_LoweringXpTotalBelowSpent_Refused()
    {
        var (id, client, token) = await LockedAsync("lock-overspent");
        var document = await DocumentAsync(client, id);
        document["xp"]!["total"] = 50;

        var response = await PutAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("xp_overspent", (await ErrorAsync(response)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Put_Unlocked_CreationChangesAccepted()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "lock-open", ValidCharacter("Open"));
        var document = await DocumentAsync(client, id);
        document["baseCharacteristics"]!["WS"] = 40;
        document["skills"]!.AsArray().RemoveAt(0);

        var response = await PutAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Put_AfterCareerChange_MessageSaysForGood()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "lock-career", ValidCharacter("Career"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "vagabond" })).StatusCode);
        var document = await DocumentAsync(client, id);
        document["sex"] = "male";

        var response = await PutAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await ErrorAsync(response);
        Assert.Equal("creation-locked", error.GetProperty("code").GetString());
        Assert.Equal("sex", error.GetProperty("field").GetString());
        Assert.Equal("Creation steps are locked for good after a career change.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Put_PreV4PaidCharacter_StaysLocked()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "lock-v3",
            ValidCharacter("OldPaid", advances: new JsonObject { ["WS"] = 5 }, xpSpent: 100));
        await using (var factory = new ApiFactory(fixture.ConnectionString))
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var row = await db.Characters.SingleAsync(c => c.Id == id);
            var stored = JsonNode.Parse(row.Document)!.AsObject();
            stored["schemaVersion"] = 3;
            stored["careerHistory"]![0]!.AsObject().Remove("purchases");
            row.Document = stored.ToJsonString();
            row.SchemaVersion = 3;
            await db.SaveChangesAsync();
        }

        var document = await DocumentAsync(client, id);
        document["advances"]!["WS"] = 0;

        var response = await PutAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await ErrorAsync(response);
        Assert.Equal("creation-locked", error.GetProperty("code").GetString());
        Assert.Equal("advances", error.GetProperty("field").GetString());
        Assert.Equal("Creation steps are locked: XP was spent before purchases were logged.", error.GetProperty("message").GetString());
    }
}
