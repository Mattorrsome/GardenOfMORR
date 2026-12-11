using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Encounters;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Concurrency;

/// <summary>
/// Story 29b: the xmin concurrency token + optional If-Match on both document types, and the one
/// version seam per document type (newer-version refusal, migration failure envelope, post-migration
/// validation).
/// </summary>
[Collection(PostgresCollection.Name)]
public class DocumentGuardsTests(PostgresFixture fixture) : IAsyncLifetime
{
    private ApiFactory _factory = null!;

    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _factory = new ApiFactory(fixture.ConnectionString);
    }

    public async Task DisposeAsync() => await _factory.DisposeAsync();

    // ---- concurrency: characters --------------------------------------------------------------

    [Fact]
    public async Task CharacterPut_TwoTabsOnOneVersion_FirstWins_SecondIs409_NothingLost()
    {
        var client = await SignInAsync("two-tabs");
        var id = await CreateCharacter(client);
        var version = (await Get(client, $"/api/characters/{id}")).GetProperty("version").GetUInt32();

        var first = await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("Tab One"), ifMatch: version);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var firstBody = await first.Content.ReadFromJsonAsync<JsonElement>();
        Assert.NotEqual(version, firstBody.GetProperty("version").GetUInt32());

        var second = await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("Tab Two"), ifMatch: version);
        await AssertError(second, HttpStatusCode.Conflict, "edit_conflict");
        Assert.Equal("Tab One", (await CharacterRow(id)).Name);
    }

    [Fact]
    public async Task CharacterPut_WithoutIfMatch_LastWriteWins()
    {
        var client = await SignInAsync("no-if-match");
        var id = await CreateCharacter(client);
        await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("First"));

        var response = await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("Second"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Second", (await CharacterRow(id)).Name);
    }

    [Fact]
    public async Task CharacterDelete_StaleIfMatch_Is409_AndKeepsTheRow()
    {
        var client = await SignInAsync("delete-stale");
        var id = await CreateCharacter(client);
        var version = (await Get(client, $"/api/characters/{id}")).GetProperty("version").GetUInt32();
        await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("Changed"));

        var response = await Send(client, HttpMethod.Delete, $"/api/characters/{id}", null, ifMatch: version);

        await AssertError(response, HttpStatusCode.Conflict, "edit_conflict");
        Assert.NotNull(await CharacterRowOrNull(id));
    }

    [Fact]
    public async Task CharacterDelete_FreshIfMatch_Deletes()
    {
        var client = await SignInAsync("delete-fresh");
        var id = await CreateCharacter(client);
        var version = (await Get(client, $"/api/characters/{id}")).GetProperty("version").GetUInt32();

        var response = await Send(client, HttpMethod.Delete, $"/api/characters/{id}", null, ifMatch: version);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Null(await CharacterRowOrNull(id));
    }

    [Fact]
    public async Task CharacterPut_AfterConcurrentDelete_Is404()
    {
        var client = await SignInAsync("delete-then-put");
        var id = await CreateCharacter(client);
        var version = (await Get(client, $"/api/characters/{id}")).GetProperty("version").GetUInt32();
        await Send(client, HttpMethod.Delete, $"/api/characters/{id}", null);

        var response = await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("Ghost"), ifMatch: version);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task CharacterRow_IsGuardedByAConcurrencyToken()
    {
        // The deterministic form of "two server-side read-modify-writes race": a tracked copy read
        // before someone else's write must not save over it.
        var client = await SignInAsync("token");
        var id = await CreateCharacter(client);

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var stale = await db.Characters.SingleAsync(c => c.Id == id);

        await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("Winner"));

        stale.Name = "Loser";
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => db.SaveChangesAsync());
    }

    [Fact]
    public async Task VampireOverlay_RacingPair_ExactlyOneWins()
    {
        var client = await SignInAsync("overlay-race");
        var id = await CreateCharacter(client);

        var responses = await Task.WhenAll(
            Send(client, HttpMethod.Post, $"/api/characters/{id}/vampire-overlay", new { bloodline = "lahmian" }),
            Send(client, HttpMethod.Post, $"/api/characters/{id}/vampire-overlay", new { bloodline = "lahmian" }));

        Assert.Equal(
            [HttpStatusCode.OK, HttpStatusCode.Conflict],
            responses.Select(r => r.StatusCode).OrderBy(s => (int)s).ToArray());
    }

    // ---- concurrency: encounters --------------------------------------------------------------

    [Fact]
    public async Task EncounterPut_StaleIfMatch_Is409_FreshIfMatch_Saves()
    {
        var client = await SignInAsync("enc-put");
        var created = await SendOk(client, HttpMethod.Post, "/api/encounters", new { name = "Ambush" }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        var version = created.GetProperty("version").GetUInt32();
        var doc = JsonNode.Parse(created.GetProperty("document").GetRawText())!.AsObject();

        doc["round"] = 2;
        var saved = await SendOk(client, HttpMethod.Put, $"/api/encounters/{id}", doc, ifMatch: version);
        Assert.NotEqual(version, saved.GetProperty("version").GetUInt32());

        doc["round"] = 3;
        var stale = await Send(client, HttpMethod.Put, $"/api/encounters/{id}", doc, ifMatch: version);
        await AssertError(stale, HttpStatusCode.Conflict, "edit_conflict");
        Assert.Equal(2, JsonNode.Parse((await EncounterRow(id)).Document)!["round"]!.GetValue<int>());
    }

    [Fact]
    public async Task EncounterDelete_StaleIfMatch_Is409_AndKeepsTheRow()
    {
        var client = await SignInAsync("enc-delete");
        var created = await SendOk(client, HttpMethod.Post, "/api/encounters", new { name = "Ambush" }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        var version = created.GetProperty("version").GetUInt32();
        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/combatants", new { @ref = new { type = "statblock", slug = "bandit" } });

        var response = await Send(client, HttpMethod.Delete, $"/api/encounters/{id}", null, ifMatch: version);

        await AssertError(response, HttpStatusCode.Conflict, "edit_conflict");
        Assert.NotNull(await EncounterRow(id));
    }

    [Fact]
    public async Task EncounterList_CarriesTheVersion()
    {
        var client = await SignInAsync("enc-list");
        var created = await SendOk(client, HttpMethod.Post, "/api/encounters", new { name = "Ambush" }, HttpStatusCode.Created);

        var list = await Get(client, "/api/encounters");

        Assert.Equal(created.GetProperty("version").GetUInt32(), list[0].GetProperty("version").GetUInt32());
    }

    // ---- version seam: a row from a newer deploy ----------------------------------------------

    [Fact]
    public async Task NewerCharacterRow_IsRefusedByEveryReader_AndNeverOverwritten()
    {
        var client = await SignInAsync("newer-char");
        var id = await CreateCharacter(client);
        await RewriteCharacter(id, row =>
        {
            row.SchemaVersion = 5;
            var doc = JsonNode.Parse(row.Document)!.AsObject();
            doc["schemaVersion"] = 5;
            doc["fromTheFuture"] = true;
            row.Document = doc.ToJsonString();
        });
        var before = (await CharacterRow(id)).Document;

        foreach (var response in new[]
        {
            await Send(client, HttpMethod.Get, $"/api/characters/{id}", null),
            await Send(client, HttpMethod.Get, "/api/characters", null),
            await Send(client, HttpMethod.Put, $"/api/characters/{id}", Character("Older App")),
            await Send(client, HttpMethod.Post, $"/api/characters/{id}/advance", new { kind = "characteristic", key = "WS" }),
            await Send(client, HttpMethod.Post, $"/api/characters/{id}/vampire-overlay", new { bloodline = "lahmian" }),
            await Send(client, HttpMethod.Get, $"/api/characters/{id}/insanity/fear-test?roll=50", null),
            await Send(client, HttpMethod.Get, $"/api/characters/{id}/statblock", null),
            await Send(client, HttpMethod.Post, "/api/roll/fear", new { targetRef = new { kind = "character", id }, kind = "fear", roll = 50 }),
            await Send(client, HttpMethod.Post, "/api/slaughter-margin", new { characterId = id }),
        })
        {
            await AssertError(response, HttpStatusCode.Conflict, "document_from_newer_version");
        }

        var after = await CharacterRow(id);
        Assert.Equal(5, after.SchemaVersion);
        Assert.Equal(before, after.Document);
    }

    [Fact]
    public async Task NewerEncounterRow_IsRefusedOnReadAndPut_AndNeverOverwritten()
    {
        var client = await SignInAsync("newer-enc");
        var created = await SendOk(client, HttpMethod.Post, "/api/encounters", new { name = "Ambush" }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        var doc = JsonNode.Parse(created.GetProperty("document").GetRawText())!.AsObject();
        await RewriteEncounter(id, row => row.SchemaVersion = EncounterSchemaValidator.CurrentVersion + 1);

        await AssertError(await Send(client, HttpMethod.Get, $"/api/encounters/{id}", null), HttpStatusCode.Conflict, "document_from_newer_version");
        await AssertError(await Send(client, HttpMethod.Get, "/api/encounters", null), HttpStatusCode.Conflict, "document_from_newer_version");
        await AssertError(await Send(client, HttpMethod.Put, $"/api/encounters/{id}", doc), HttpStatusCode.Conflict, "document_from_newer_version");
        await AssertError(
            await Send(client, HttpMethod.Post, $"/api/encounters/{id}/combatants", new { @ref = new { type = "statblock", slug = "bandit" } }),
            HttpStatusCode.Conflict, "document_from_newer_version");

        Assert.Equal(EncounterSchemaValidator.CurrentVersion + 1, (await EncounterRow(id)).SchemaVersion);
    }

    // ---- version seam: a stale row whose migration fails ---------------------------------------

    [Fact]
    public async Task StaleCharacterRow_StepThrows_EveryReaderIsAnEnvelope_Never500()
    {
        CharacterMigrations.Register(0, _ => throw new InvalidOperationException("step 0 exploded"));
        var client = await SignInAsync("step-throws");
        var id = await CreateCharacter(client);
        await RewriteCharacter(id, row => row.SchemaVersion = 0);

        foreach (var response in new[]
        {
            await Send(client, HttpMethod.Get, $"/api/characters/{id}", null),
            await Send(client, HttpMethod.Post, $"/api/characters/{id}/advance", new { kind = "characteristic", key = "WS" }),
            await Send(client, HttpMethod.Post, $"/api/characters/{id}/vampire-overlay", new { bloodline = "lahmian" }),
            await Send(client, HttpMethod.Get, $"/api/characters/{id}/insanity/fear-test?roll=50", null),
            await Send(client, HttpMethod.Get, $"/api/characters/{id}/insanity/terror-test?roll=50", null),
            await Send(client, HttpMethod.Get, $"/api/characters/{id}/insanity/breaking-point-test", null),
            await Send(client, HttpMethod.Get, $"/api/characters/{id}/insanity/cure-eligibility", null),
        })
        {
            await AssertError(response, HttpStatusCode.BadRequest, "character_migration_failed");
        }
    }

    [Fact]
    public async Task StaleCharacterRow_MigratesToAnInvalidDocument_IsMigrationFailed_NamingTheVersion()
    {
        var client = await SignInAsync("bad-migration");
        var id = await CreateCharacter(client);
        await RewriteCharacter(id, row =>
        {
            row.SchemaVersion = 1;
            var doc = JsonNode.Parse(row.Document)!.AsObject();
            doc["schemaVersion"] = 1;
            doc.Remove("shallyaMercyUsed");
            doc.Remove("race"); // the real v1 -> v2 step can't invent this, so its output is invalid v2
            row.Document = doc.ToJsonString();
        });

        var error = await AssertError(await Send(client, HttpMethod.Get, $"/api/characters/{id}", null), HttpStatusCode.BadRequest, "character_migration_failed");

        Assert.Contains("schemaVersion 1", error.GetProperty("message").GetString());
    }

    [Fact]
    public void Migrate_Downgrade_Throws()
    {
        Assert.Throws<InvalidOperationException>(() => CharacterMigrations.Migrate(new JsonObject(), 3, 2));
        Assert.Throws<InvalidOperationException>(() => EncounterMigrations.Migrate(new JsonObject(), 3, 2));
    }

    // ---- plumbing ------------------------------------------------------------------------------

    private async Task<Guid> CreateCharacter(HttpClient client) =>
        (await SendOk(client, HttpMethod.Post, "/api/characters", Character("Grethe"), HttpStatusCode.Created)).GetProperty("id").GetGuid();

    private static async Task<JsonElement> AssertError(HttpResponseMessage response, HttpStatusCode expected, string code)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{response.RequestMessage!.Method} {response.RequestMessage.RequestUri}: {(int)response.StatusCode} {text}");
        var body = JsonDocument.Parse(text).RootElement;
        Assert.Equal(code, body.GetProperty("code").GetString());
        return body;
    }

    private static async Task<JsonElement> Get(HttpClient client, string url)
    {
        var response = await client.GetAsync(url);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"{(int)response.StatusCode}: {text}");
        return JsonDocument.Parse(text).RootElement;
    }

    private static async Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string url, object? body, uint? ifMatch = null)
    {
        var request = new HttpRequestMessage(method, url);
        if (body is not null)
        {
            request.Content = body is JsonNode node
                ? new StringContent(node.ToJsonString(), Encoding.UTF8, "application/json")
                : JsonContent.Create(body);
        }

        request.Headers.Add("X-XSRF-TOKEN", await TestAuth.GetAntiforgeryTokenAsync(client));
        if (ifMatch is { } v)
        {
            request.Headers.TryAddWithoutValidation("If-Match", $"\"{v}\"");
        }

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> SendOk(
        HttpClient client, HttpMethod method, string url, object? body, HttpStatusCode expected = HttpStatusCode.OK, uint? ifMatch = null)
    {
        var response = await Send(client, method, url, body, ifMatch);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        return JsonDocument.Parse(text).RootElement;
    }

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

    private async Task<CharacterDocument?> CharacterRowOrNull(Guid id)
    {
        using var scope = _factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Characters.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id);
    }

    private async Task<CharacterDocument> CharacterRow(Guid id) => (await CharacterRowOrNull(id))!;

    private async Task<EncounterDocument> EncounterRow(Guid id)
    {
        using var scope = _factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Encounters.AsNoTracking().SingleAsync(e => e.Id == id);
    }

    private async Task RewriteCharacter(Guid id, Action<CharacterDocument> change)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        change((await db.Characters.FindAsync(id))!);
        await db.SaveChangesAsync();
    }

    private async Task RewriteEncounter(Guid id, Action<EncounterDocument> change)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        change((await db.Encounters.FindAsync(id))!);
        await db.SaveChangesAsync();
    }

    /// <summary>The encounter tests' minimal valid character: no advances, outlaw career.</summary>
    private static JsonObject Character(string name) => new()
    {
        ["schemaVersion"] = 4,
        ["name"] = name,
        ["kind"] = "pc",
        ["race"] = "human",
        ["sex"] = "female",
        ["books"] = new JsonArray("WFRPCore"),
        ["baseCharacteristics"] = new JsonObject
        {
            ["WS"] = 30, ["BS"] = 30, ["S"] = 30, ["T"] = 30, ["Ag"] = 30, ["Int"] = 30,
            ["WP"] = 30, ["Fel"] = 30, ["A"] = 1, ["W"] = 12, ["M"] = 4, ["Mag"] = 0, ["IP"] = 0, ["FP"] = 2,
        },
        ["advances"] = new JsonObject(),
        ["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() }),
        ["freeAdvance"] = null,
        ["skills"] = new JsonArray(),
        ["talents"] = new JsonArray(),
        ["equipment"] = new JsonObject
        {
            ["weapons"] = new JsonArray(),
            ["armour"] = new JsonArray(),
            ["trappings"] = new JsonArray(),
            ["money"] = new JsonObject { ["gc"] = 0, ["s"] = 0, ["p"] = 0 },
        },
        ["spells"] = new JsonArray(),
        ["vampire"] = null,
        ["insanities"] = new JsonArray(),
        ["injuries"] = new JsonArray(),
        ["state"] = new JsonObject { ["wounds"] = 12, ["insanity"] = 0, ["fate"] = 2, ["fortune"] = 2 },
        ["xp"] = new JsonObject { ["total"] = 500, ["spent"] = 0 },
        ["notes"] = "",
        ["shallyaMercyUsed"] = false,
        ["statBlockSlug"] = null,
    };
}
