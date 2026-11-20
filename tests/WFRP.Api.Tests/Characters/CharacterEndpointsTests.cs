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

namespace WFRP.Api.Tests.Characters;

/// <summary>Covers every row of story 14's I/O & Edge-Case Matrix via <see cref="ApiFactory"/> + <see cref="TestAuth"/>.</summary>
[Collection(PostgresCollection.Name)]
public class CharacterEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Post_ValidDocument_Returns201_WithLocationAndPersistedRow()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var userId = await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-1", "Char1");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var response = await PostCharacterAsync(client, token, ValidCharacter());

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.NotNull(response.Headers.Location);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = body.GetProperty("id").GetGuid();
        Assert.Equal(4, body.GetProperty("schemaVersion").GetInt32());
        Assert.Equal("Grethe Vogel", body.GetProperty("name").GetString());

        var row = await db.Characters.SingleAsync(c => c.Id == id);
        Assert.Equal(userId, row.OwnerId);
        Assert.Equal(4, row.SchemaVersion);
        Assert.Equal("Grethe Vogel", row.Name);
    }

    [Fact]
    public async Task Post_StoresKindFromDocument()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-kind-post", "CharKindPost");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var id = await CreateCharacterAsync(client, token);

        var row = await db.Characters.AsNoTracking().SingleAsync(c => c.Id == id);
        Assert.Equal("pc", row.Kind);
    }

    [Fact]
    public async Task Put_UpdatesKind()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-kind-put", "CharKindPut");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token, unlocked: true);

        var updated = ValidCharacter();
        updated["kind"] = "npc";
        var putResponse = await PutCharacterAsync(client, token, id, updated);
        Assert.Equal(HttpStatusCode.OK, putResponse.StatusCode);

        var row = await db.Characters.AsNoTracking().SingleAsync(c => c.Id == id);
        Assert.Equal("npc", row.Kind);
    }

    [Fact]
    public async Task Post_MissingSchemaVersion_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-2", "Char2");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        document.Remove("schemaVersion");

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Contains("schemaVersion", error!.Message);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Post_UnresolvableRaceSlug_Returns400_NamingSlugAndField_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-3", "Char3");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        document["race"] = "not-a-real-race";

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("unresolved_reference", error!.Code);
        Assert.Equal("race", error.Field);
        Assert.Contains("not-a-real-race", error.Message);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Post_UnresolvableCareerSlug_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-3b", "Char3b");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        ((JsonObject)document["careerHistory"]![0]!)["careerSlug"] = "not-a-real-career";

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("unresolved_reference", error!.Code);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Theory]
    [InlineData("IP")]
    [InlineData("FP")]
    public async Task Post_ForbiddenAdvance_Returns400_CitingTheRule_AndPersistsNothing(string key)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", $"char-adv-{key}", $"CharAdv{key}");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        ((JsonObject)document["advances"]!)[key] = 1;

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("forbidden_advance", error!.Code);
        Assert.Equal($"advances.{key}", error.Field);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Post_WoundsAboveMax_Returns400_CitingWoundsInvariant_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-wounds-hi", "CharWoundsHi");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        ((JsonObject)document["state"]!)["wounds"] = 999; // base.W(12) + advances.W(2) = 14 max

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("wounds_out_of_bounds", error!.Code);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Theory]
    [InlineData(15, HttpStatusCode.Created)]
    [InlineData(16, HttpStatusCode.BadRequest)]
    public async Task Post_HardyWounds_UpToStartingPlusAdvances(int wounds, HttpStatusCode expected)
    {
        // 2026-11-17: Hardy raises the Starting Profile's W by 1 -- max 12 + 1 + advances.W 2 = 15.
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", $"char-hardy-{wounds}", $"CharHardy{wounds}");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        ((JsonArray)document["talents"]!).Add(new JsonObject { ["talentSlug"] = "hardy", ["times"] = 1, ["source"] = "table:2-4" });
        ((JsonObject)document["state"]!)["wounds"] = wounds;

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(expected, response.StatusCode);
    }

    [Fact]
    public async Task Post_FortuneExceedsFate_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-fortune", "CharFortune");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        ((JsonObject)document["state"]!)["fortune"] = 5; // fate stays 2

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("fortune_exceeds_fate", error!.Code);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Post_XpOverspent_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-xp", "CharXp");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        ((JsonObject)document["xp"]!)["spent"] = 999; // total stays 400

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("xp_overspent", error!.Code);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Post_FreeAdvanceNotInAdvances_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-free-adv", "CharFreeAdv");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        document["freeAdvance"] = "BS"; // advances has WS/Ag/W, not BS

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("free_advance_not_in_advances", error!.Code);
        Assert.Equal("freeAdvance", error.Field);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Post_CareerHistoryExceedsAdvances_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-hist-exceeds", "CharHistExceeds");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        // advances.WS is 10; the career history claims 15 was taken under this career.
        ((JsonObject)document["careerHistory"]![0]!)["advancesTaken"] = new JsonObject { ["WS"] = 15 };

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("career_history_exceeds_advances", error!.Code);
        Assert.Equal("advances.WS", error.Field);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Post_AdvanceWithoutBaseCharacteristic_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-adv-no-base", "CharAdvNoBase");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        ((JsonObject)document["baseCharacteristics"]!)["Mag"] = null;
        ((JsonObject)document["advances"]!)["Mag"] = 1;

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("advance_without_base_characteristic", error!.Code);
        Assert.Equal("advances.Mag", error.Field);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Get_OwnedCharacter_Returns200_WithDocument()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-get", "CharGet");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token);

        var response = await client.GetAsync($"/api/characters/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("human", body.GetProperty("document").GetProperty("race").GetString());
    }

    [Fact]
    public async Task Get_AnotherOwnersCharacter_Returns404()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var ownerClient = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(ownerClient, db, "Google", "char-owner", "CharOwner");
        var ownerToken = await TestAuth.GetAntiforgeryTokenAsync(ownerClient);
        var id = await CreateCharacterAsync(ownerClient, ownerToken);

        var otherClient = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(otherClient, db, "Google", "char-intruder", "CharIntruder");

        var response = await otherClient.GetAsync($"/api/characters/{id}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Put_AnotherOwnersCharacter_Returns404_AndDoesNotModify()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var ownerClient = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(ownerClient, db, "Google", "char-owner2", "CharOwner2");
        var ownerToken = await TestAuth.GetAntiforgeryTokenAsync(ownerClient);
        var id = await CreateCharacterAsync(ownerClient, ownerToken);

        var otherClient = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(otherClient, db, "Google", "char-intruder2", "CharIntruder2");
        var otherToken = await TestAuth.GetAntiforgeryTokenAsync(otherClient);

        var document = ValidCharacter("Hijacked");
        var response = await PutCharacterAsync(otherClient, otherToken, id, document);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var row = await db.Characters.SingleAsync(c => c.Id == id);
        Assert.Equal("Grethe Vogel", row.Name);
    }

    [Fact]
    public async Task Delete_AnotherOwnersCharacter_Returns404_AndDoesNotDelete()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var ownerClient = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(ownerClient, db, "Google", "char-owner3", "CharOwner3");
        var ownerToken = await TestAuth.GetAntiforgeryTokenAsync(ownerClient);
        var id = await CreateCharacterAsync(ownerClient, ownerToken);

        var otherClient = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(otherClient, db, "Google", "char-intruder3", "CharIntruder3");
        var otherToken = await TestAuth.GetAntiforgeryTokenAsync(otherClient);

        var response = await TestAuth.DeleteWithTokenAsync(otherClient, $"/api/characters/{id}", otherToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(1, await db.Characters.CountAsync(c => c.Id == id));
    }

    [Fact]
    public async Task Put_ValidUpdate_Returns200_AndIsReflectedOnGet()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-put", "CharPut");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token);

        var updated = ValidCharacter("Grethe Renamed");
        ((JsonObject)updated["state"]!)["wounds"] = 5;

        var putResponse = await PutCharacterAsync(client, token, id, updated);
        Assert.Equal(HttpStatusCode.OK, putResponse.StatusCode);

        var getResponse = await client.GetAsync($"/api/characters/{id}");
        var body = await getResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Grethe Renamed", body.GetProperty("name").GetString());
        Assert.Equal(5, body.GetProperty("document").GetProperty("state").GetProperty("wounds").GetInt32());
    }

    /// <summary>Story 30a: injuries round-trip as slug references (CAP-10). Pairing is not
    /// validated (`lost-eye` on `Arm` is accepted) and duplicates (both arms) are kept.</summary>
    [Theory]
    [InlineData("lost-hand:Arm")]
    [InlineData("lost-eye:Arm")]
    [InlineData("lost-arm:Arm", "lost-arm:Arm")]
    public async Task Put_WithInjuries_Returns200_AndRoundTripsUnchanged(params string[] injuries)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", $"char-inj-{Guid.NewGuid():N}", $"CharInj{Guid.NewGuid():N}");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token);

        var updated = ValidCharacter();
        var sent = new JsonArray(injuries
            .Select(i => i.Split(':'))
            .Select(p => (JsonNode)new JsonObject { ["injurySlug"] = p[0], ["location"] = p[1] })
            .ToArray());
        updated["injuries"] = sent.DeepClone();

        var putResponse = await PutCharacterAsync(client, token, id, updated);
        Assert.Equal(HttpStatusCode.OK, putResponse.StatusCode);

        var body = await (await client.GetAsync($"/api/characters/{id}")).Content.ReadFromJsonAsync<JsonElement>();
        var got = JsonNode.Parse(body.GetProperty("document").GetProperty("injuries").GetRawText());
        Assert.True(JsonNode.DeepEquals(sent, got), got!.ToJsonString());
    }

    [Fact]
    public async Task Delete_OwnedCharacter_Returns204_AndRemovesRow()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-delete", "CharDelete");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token);

        var response = await TestAuth.DeleteWithTokenAsync(client, $"/api/characters/{id}", token);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(0, await db.Characters.CountAsync(c => c.Id == id));
    }

    [Fact]
    public async Task List_ReturnsOnlyTheCallersCharacters()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var mineClient = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(mineClient, db, "Google", "char-list-mine", "CharListMine");
        var mineToken = await TestAuth.GetAntiforgeryTokenAsync(mineClient);
        await CreateCharacterAsync(mineClient, mineToken);

        var otherClient = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(otherClient, db, "Google", "char-list-other", "CharListOther");
        var otherToken = await TestAuth.GetAntiforgeryTokenAsync(otherClient);
        await CreateCharacterAsync(otherClient, otherToken);

        var response = await mineClient.GetAsync("/api/characters");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<List<JsonElement>>();
        Assert.Single(body!);
    }

    [Fact]
    public async Task List_KindPc_ReturnsOnlyPcSummaries()
    {
        var (client, token, _, _, factory) = await SignInAsync("list-kind-pc");
        await using var _f = factory;
        await CreateCharacterAsync(client, token, "Pc One");
        var npc = ValidCharacter("Npc One");
        npc["kind"] = "npc";
        (await PostCharacterAsync(client, token, npc)).EnsureSuccessStatusCode();

        var response = await client.GetAsync("/api/characters?kind=pc");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<List<JsonElement>>();
        var item = Assert.Single(body!);
        Assert.Equal("pc", item.GetProperty("kind").GetString());
        Assert.Equal("Pc One", item.GetProperty("name").GetString());
        Assert.Equal("human", item.GetProperty("race").GetString());
        Assert.Equal("Outlaw", item.GetProperty("careerName").GetString());
        Assert.Equal(JsonValueKind.Null, item.GetProperty("unreadable").ValueKind);
        Assert.False(item.TryGetProperty("document", out _));
    }

    [Fact]
    public async Task List_KindNpc_IncludesNullKindRowsByDocument()
    {
        var (client, token, db, _, factory) = await SignInAsync("list-kind-null");
        await using var _f = factory;
        var npc = ValidCharacter("Old Npc");
        npc["kind"] = "npc";
        npc["statBlockSlug"] = null;
        var id = await CreateCharacterFromAsync(client, token, npc);
        await db.Database.ExecuteSqlRawAsync("UPDATE \"Characters\" SET \"Kind\" = NULL");

        var response = await client.GetAsync("/api/characters?kind=npc");

        var body = await response.Content.ReadFromJsonAsync<List<JsonElement>>();
        var item = Assert.Single(body!);
        Assert.Equal(id, item.GetProperty("id").GetGuid());
        Assert.Equal("npc", item.GetProperty("kind").GetString());
    }

    [Fact]
    public async Task List_UnknownKind_400()
    {
        var (client, _, _, _, factory) = await SignInAsync("list-kind-bad");
        await using var _f = factory;

        var response = await client.GetAsync("/api/characters?kind=dragon");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("unknown_kind", error!.Code);
        Assert.Equal("'dragon' is not pc or npc.", error.Message);
        Assert.Equal("kind", error.Field);
    }

    [Fact]
    public async Task List_Kind_FlagsNewerVersionRow_InsteadOfFailing()
    {
        var (client, token, db, _, factory) = await SignInAsync("list-kind-newer");
        await using var _f = factory;
        await CreateCharacterAsync(client, token, "Fine");
        var newerId = await CreateCharacterAsync(client, token, "Newer");
        await db.Database.ExecuteSqlRawAsync("UPDATE \"Characters\" SET \"SchemaVersion\" = 99 WHERE \"Id\" = {0}", newerId);

        var response = await client.GetAsync("/api/characters?kind=pc");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<List<JsonElement>>();
        Assert.Equal(2, body!.Count);
        var flagged = body.Single(i => i.GetProperty("id").GetGuid() == newerId);
        Assert.Equal("newer_version", flagged.GetProperty("unreadable").GetString());
        Assert.Equal("Newer", flagged.GetProperty("name").GetString());
        Assert.Equal(JsonValueKind.Null, flagged.GetProperty("careerName").ValueKind);
        Assert.Equal(JsonValueKind.Null, body.Single(i => i.GetProperty("name").GetString() == "Fine").GetProperty("unreadable").ValueKind);
    }

    [Fact]
    public async Task List_NoKind_UnchangedShape()
    {
        var (client, token, _, _, factory) = await SignInAsync("list-nokind");
        await using var _f = factory;
        await CreateCharacterAsync(client, token);

        var body = await (await client.GetAsync("/api/characters")).Content.ReadFromJsonAsync<List<JsonElement>>();

        var item = Assert.Single(body!);
        Assert.Equal(JsonValueKind.Object, item.GetProperty("document").ValueKind);
        Assert.Equal(4, item.GetProperty("schemaVersion").GetInt32());
    }

    private static async Task<Guid> CreateCharacterFromAsync(HttpClient client, string token, JsonObject document)
    {
        var response = await PostCharacterAsync(client, token, document);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task Post_Unauthenticated_Returns401()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(ValidCharacter().ToJsonString(), Encoding.UTF8, "application/json")
        };
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Get_Unauthenticated_Returns401()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        var response = await client.GetAsync($"/api/characters/{Guid.NewGuid()}");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Post_WithoutAntiforgeryToken_Returns400_AndPersistsNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-noaf", "CharNoAf");

        var response = await client.PostAsJsonAsync("/api/characters", ValidCharacter());

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    [Fact]
    public async Task Put_WithoutAntiforgeryToken_Returns400_AndDoesNotModify()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-put-noaf", "CharPutNoAf");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token);

        var response = await client.PutAsJsonAsync($"/api/characters/{id}", ValidCharacter("Hijacked"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var row = await db.Characters.SingleAsync(c => c.Id == id);
        Assert.Equal("Grethe Vogel", row.Name);
    }

    [Fact]
    public async Task Delete_WithoutAntiforgeryToken_Returns400_AndDoesNotDelete()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-delete-noaf", "CharDeleteNoAf");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token);

        var response = await client.DeleteAsync($"/api/characters/{id}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(1, await db.Characters.CountAsync(c => c.Id == id));
    }

    [Fact]
    public async Task Put_ForbiddenAdvance_Returns400_CitingTheRule_AndDoesNotModify()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-put-invariant", "CharPutInvariant");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateCharacterAsync(client, token, unlocked: true);

        var document = ValidCharacter("Should Not Land");
        ((JsonObject)document["advances"]!)["IP"] = 1;

        var response = await PutCharacterAsync(client, token, id, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("forbidden_advance", error!.Code);

        var row = await db.Characters.SingleAsync(c => c.Id == id);
        Assert.Equal("Grethe Vogel", row.Name); // unchanged -- the pipeline runs before the row is touched
    }

    [Fact]
    public async Task Post_MalformedNestedField_Returns400_NamingTheNestedField()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "char-nested-schema", "CharNestedSchema");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        // A number instead of a string. anySlug (equipment.weapons[].weaponSlug) is `anyOf` two
        // string-typed defs (slug/qualifiedSlug), which is exactly the shape CharacterSchemaValidator's
        // deepest-node picker exists to see through -- both anyOf branches fail here (a genuine
        // failure, not the passing-alternative noise the picker is built to ignore), and the picker
        // must still land on THIS nested location rather than some shallow rollup.
        ((JsonObject)document["equipment"]!["weapons"]![0]!)["weaponSlug"] = 12345;

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("schema_validation_failed", error!.Code);
        Assert.Equal("equipment.weapons.0.weaponSlug", error.Field);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    public static IEnumerable<object[]> UnresolvableSlugCases()
    {
        yield return
        [
            "skills.skillSlug",
            (Action<JsonObject>)(doc => ((JsonObject)doc["skills"]![0]!)["skillSlug"] = "not-a-real-skill")
        ];
        yield return
        [
            "talents.talentSlug",
            (Action<JsonObject>)(doc => ((JsonObject)doc["talents"]![0]!)["talentSlug"] = "not-a-real-talent")
        ];
        yield return
        [
            "equipment.weapons.weaponSlug",
            (Action<JsonObject>)(doc => ((JsonObject)doc["equipment"]!["weapons"]![0]!)["weaponSlug"] = "not-a-real-weapon")
        ];
        yield return
        [
            "equipment.armour.armourSlug",
            (Action<JsonObject>)(doc => ((JsonObject)doc["equipment"]!["armour"]![0]!)["armourSlug"] = "not-a-real-armour")
        ];
        yield return
        [
            "equipment.trappings.trappingSlug",
            (Action<JsonObject>)(doc => ((JsonObject)doc["equipment"]!["trappings"]![0]!)["trappingSlug"] = "not-a-real-trapping")
        ];
        yield return
        [
            "spells.spellSlug",
            (Action<JsonObject>)(doc => ((JsonObject)doc["spells"]![0]!)["spellSlug"] = "not-a-real-spell")
        ];
        yield return
        [
            "insanities.insanitySlug",
            (Action<JsonObject>)(doc => ((JsonObject)doc["insanities"]![0]!)["insanitySlug"] = "not-a-real-insanity")
        ];
        yield return
        [
            // ValidCharacter carries no injury, so the negative case is built by adding one.
            "injuries.injurySlug",
            (Action<JsonObject>)(doc => ((JsonArray)doc["injuries"]!).Add(
                new JsonObject { ["injurySlug"] = "not-a-real-injury", ["location"] = "Arm" }))
        ];
    }

    [Theory]
    [MemberData(nameof(UnresolvableSlugCases))]
    public async Task Post_UnresolvableSlug_Returns400_NamingFieldAndPersistsNothing(string expectedField, Action<JsonObject> corrupt)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", $"char-slug-{Guid.NewGuid():N}", $"CharSlug{Guid.NewGuid():N}");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        corrupt(document);

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("unresolved_reference", error!.Code);
        Assert.Equal(expectedField, error.Field);
        Assert.Equal(0, await db.Characters.CountAsync());
    }

    /// <summary>The fixture's xp.spent 300 with no purchase log is a pre-v4 paid spend, so the saved character is
    /// creation-locked; <paramref name="unlocked"/> saves it with nothing spent, for tests that edit creation fields.</summary>
    private static async Task<Guid> CreateCharacterAsync(HttpClient client, string token, string name = "Grethe Vogel", bool unlocked = false)
    {
        var document = ValidCharacter(name);
        if (unlocked)
        {
            document["xp"]!["spent"] = 0;
        }

        var response = await PostCharacterAsync(client, token, document);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetGuid();
    }

    // ---- character.v3: creature careers and the bestiary entry (2026-11-06) --------------------

    private async Task<(HttpClient Client, string Token, AppDbContext Db, Guid UserId, ApiFactory Factory)> SignInAsync(string subject)
    {
        var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        var db = factory.Services.CreateScope().ServiceProvider.GetRequiredService<AppDbContext>();
        var userId = await TestAuth.CompleteFirstLoginAsync(client, db, "Google", subject, subject);
        return (client, await TestAuth.GetAntiforgeryTokenAsync(client), db, userId, factory);
    }

    private static JsonObject WithCareer(JsonObject document, string kind, string careerSlug)
    {
        document["kind"] = kind;
        document["careerHistory"]![0]!["careerSlug"] = careerSlug;
        return document;
    }

    [Fact]
    public async Task Post_PcWithCreatureCareer_Returns400()
    {
        var (client, token, _, _, factory) = await SignInAsync("v3-pc-creature");
        await using var _f = factory;

        var response = await PostCharacterAsync(client, token, WithCareer(ValidCharacter(), "pc", "brute"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("creature_career_not_for_pc", error!.Code);
        Assert.Equal("careerHistory[0].careerSlug", error.Field);
    }

    [Fact]
    public async Task Post_NpcWithCreatureCareer_Succeeds()
    {
        var (client, token, _, _, factory) = await SignInAsync("v3-npc-creature");
        await using var _f = factory;
        var document = WithCareer(ValidCharacter(), "npc", "brute");
        document["statBlockSlug"] = "gor";

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("gor", body.GetProperty("document").GetProperty("statBlockSlug").GetString());
    }

    [Fact]
    public async Task Post_NonVampireNpcWithVampireCareer_Returns400()
    {
        var (client, token, _, _, factory) = await SignInAsync("v3-npc-vampire-career");
        await using var _f = factory;

        var response = await PostCharacterAsync(client, token, WithCareer(ValidCharacter(), "npc", "thrall"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("vampire_career_requires_vampire", error!.Code);
        Assert.Equal("careerHistory[0].careerSlug", error.Field);
    }

    [Fact]
    public async Task Post_VampireStatBlockNpcWithVampireCareer_Succeeds()
    {
        var (client, token, _, _, factory) = await SignInAsync("v3-npc-vampire-entry");
        await using var _f = factory;
        var document = WithCareer(ValidCharacter(), "npc", "thrall");
        document["statBlockSlug"] = "lahmian";

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task Post_UnknownStatBlockSlug_Returns400()
    {
        var (client, token, _, _, factory) = await SignInAsync("v3-unknown-entry");
        await using var _f = factory;
        var document = ValidCharacter();
        document["kind"] = "npc";
        document["statBlockSlug"] = "no-such-thing";

        var response = await PostCharacterAsync(client, token, document);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("statBlockSlug", error!.Field);
    }

    [Fact]
    public async Task Get_V2Document_MigratesWithNullStatBlockSlug()
    {
        var (client, _, db, userId, factory) = await SignInAsync("v3-migrate");
        await using var _f = factory;
        var v2 = ValidCharacter();
        v2["schemaVersion"] = 2;
        v2.Remove("statBlockSlug");
        ((JsonObject)v2["careerHistory"]![0]!).Remove("purchases");
        var row = new CharacterDocument
        {
            Id = Guid.NewGuid(), OwnerId = userId, SchemaVersion = 2, Name = "Grethe Vogel",
            Document = v2.ToJsonString(), CreatedUtc = DateTime.UtcNow, UpdatedUtc = DateTime.UtcNow,
        };
        db.Characters.Add(row);
        await db.SaveChangesAsync();

        var body = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{row.Id}");

        Assert.Equal(4, body.GetProperty("schemaVersion").GetInt32());
        Assert.Equal(4, body.GetProperty("document").GetProperty("schemaVersion").GetInt32());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("document").GetProperty("statBlockSlug").ValueKind);
    }

    [Fact]
    public async Task Read_V3Row_MigratesToV4()
    {
        var (client, _, db, userId, factory) = await SignInAsync("v4-migrate");
        await using var _f = factory;
        var v3 = ValidCharacter();
        v3["schemaVersion"] = 3;
        ((JsonObject)v3["careerHistory"]![0]!).Remove("purchases");
        var row = new CharacterDocument
        {
            Id = Guid.NewGuid(), OwnerId = userId, SchemaVersion = 3, Name = "Grethe Vogel",
            Document = v3.ToJsonString(), CreatedUtc = DateTime.UtcNow, UpdatedUtc = DateTime.UtcNow,
        };
        db.Characters.Add(row);
        await db.SaveChangesAsync();

        var body = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{row.Id}");

        Assert.Equal(4, body.GetProperty("schemaVersion").GetInt32());
        var entry = body.GetProperty("document").GetProperty("careerHistory")[0];
        Assert.Equal(0, entry.GetProperty("purchases").GetArrayLength());
    }

    private static async Task<HttpResponseMessage> PostCharacterAsync(HttpClient client, string token, JsonObject document)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(document.ToJsonString(), Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> PutCharacterAsync(HttpClient client, string token, Guid id, JsonObject document)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, $"/api/characters/{id}")
        {
            Content = new StringContent(document.ToJsonString(), Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    /// <summary>A full, valid v1 document (data-model.md §2.1) built from slugs that exist in the
    /// real seed: human/outlaw/concealment/rover/hand-weapon/leather-jack/rags/magic-dart/
    /// the-beast-within. `injuries` stays empty; the positive injury cases live in
    /// <see cref="Put_WithInjuries_Returns200_AndRoundTripsUnchanged"/>.</summary>
    private static JsonObject ValidCharacter(string name = "Grethe Vogel") => new()
    {
        ["schemaVersion"] = 4,
        ["name"] = name,
        ["kind"] = "pc",
        ["race"] = "human",
        ["sex"] = "female",
        ["books"] = new JsonArray("WFRPCore"),
        ["baseCharacteristics"] = new JsonObject
        {
            ["WS"] = 31, ["BS"] = 28, ["S"] = 30, ["T"] = 34, ["Ag"] = 33, ["Int"] = 29,
            ["WP"] = 31, ["Fel"] = 27, ["A"] = 1, ["W"] = 12, ["M"] = 4, ["Mag"] = 0, ["IP"] = 0, ["FP"] = 2
        },
        ["advances"] = new JsonObject { ["WS"] = 10, ["Ag"] = 5, ["W"] = 2 },
        ["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() }),
        ["freeAdvance"] = null,
        ["skills"] = new JsonArray(
            new JsonObject { ["skillSlug"] = "concealment", ["spec"] = null, ["mastery"] = 10, ["source"] = "career:outlaw" }),
        ["talents"] = new JsonArray(
            new JsonObject { ["talentSlug"] = "rover", ["times"] = 1, ["source"] = "career:outlaw" }),
        ["equipment"] = new JsonObject
        {
            ["weapons"] = new JsonArray(
                new JsonObject { ["weaponSlug"] = "hand-weapon", ["craftsmanship"] = "Common", ["equipped"] = true }),
            ["armour"] = new JsonArray(
                new JsonObject { ["armourSlug"] = "leather-jack", ["craftsmanship"] = "Common" }),
            ["trappings"] = new JsonArray(
                new JsonObject { ["trappingSlug"] = "rags", ["quantity"] = 1 }),
            ["money"] = new JsonObject { ["gc"] = 3, ["s"] = 12, ["p"] = 4 }
        },
        ["spells"] = new JsonArray(new JsonObject { ["spellSlug"] = "magic-dart" }),
        ["vampire"] = null,
        ["insanities"] = new JsonArray(
            new JsonObject { ["insanitySlug"] = "the-beast-within", ["gainedFrom"] = null }),
        ["injuries"] = new JsonArray(),
        ["state"] = new JsonObject { ["wounds"] = 12, ["insanity"] = 0, ["fate"] = 2, ["fortune"] = 2 },
        ["xp"] = new JsonObject { ["total"] = 400, ["spent"] = 300 },
        ["notes"] = "",
        ["shallyaMercyUsed"] = false,
        ["statBlockSlug"] = null
    };

    private record ErrorBody(string Code, string Message, string? Field);
}
