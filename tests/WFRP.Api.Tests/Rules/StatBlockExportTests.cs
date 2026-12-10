using WFRP.Api.Characters;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Export;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class StatBlockExportTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    /// <summary>A real seeded stat block carrying a skill and a talent that both have descriptions.</summary>
    private static async Task<(string Slug, string SkillText, string TalentText)> FindAsync(HttpClient client)
    {
        var all = await client.GetFromJsonAsync<JsonElement>("/api/statblocks");
        foreach (var s in all.GetProperty("items").EnumerateArray())
        {
            var slug = s.GetProperty("slug").GetString()!;
            var d = await client.GetFromJsonAsync<JsonElement>($"/api/statblocks/{slug}");
            var skill = d.GetProperty("skills").EnumerateArray()
                .Select(x => x.GetProperty("description").GetString()!).FirstOrDefault(x => x.Length > 0);
            var talent = d.GetProperty("talents").EnumerateArray()
                .Select(x => x.GetProperty("description").GetString()!).FirstOrDefault(x => x.Length > 0);
            if (skill is not null && talent is not null)
            {
                return (slug, skill, talent);
            }
        }

        throw new InvalidOperationException("no seeded stat block has described skills and talents");
    }

    private static async Task<string> BodyAsync(HttpClient client, string url)
    {
        var r = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        return await r.Content.ReadAsStringAsync();
    }

    [Fact]
    public async Task ExportMd_Default_NoSkillDescriptions()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (slug, skill, talent) = await FindAsync(client);
        var md = await BodyAsync(client, $"/api/statblocks/{slug}/export.md");

        Assert.Contains("**Skills:**", md);
        Assert.DoesNotContain(skill, md);
        Assert.DoesNotContain(talent, md);
    }

    [Fact]
    public async Task ExportMd_SkillsParam_Ignored()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (slug, skill, talent) = await FindAsync(client);
        var md = await BodyAsync(client, $"/api/statblocks/{slug}/export.md?skills=true");
        Assert.Equal(await BodyAsync(client, $"/api/statblocks/{slug}/export.md"), md);

        Assert.DoesNotContain(skill, md);
        Assert.DoesNotContain(talent, md);
        Assert.Contains(talent, await BodyAsync(client, $"/api/statblocks/{slug}/export.md?talents=true"));
    }

    [Fact]
    public async Task ExportMd_NeverIncludesTheCreatureDescription()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var all = await client.GetFromJsonAsync<JsonElement>("/api/statblocks");
        foreach (var s in all.GetProperty("items").EnumerateArray())
        {
            var slug = s.GetProperty("slug").GetString()!;
            var d = await client.GetFromJsonAsync<JsonElement>($"/api/statblocks/{slug}");
            var description = d.GetProperty("description").GetString();
            if (string.IsNullOrEmpty(description))
            {
                continue;
            }

            var md = await BodyAsync(client, $"/api/statblocks/{slug}/export.md?talents=true");
            Assert.DoesNotContain(description, md);
            Assert.StartsWith("# ", md);
            return;
        }

        throw new InvalidOperationException("no seeded stat block has a description");
    }

    [Fact]
    public async Task ExportMd_DifferentFlags_DifferentBodies()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (slug, _, _) = await FindAsync(client);
        var plain = await BodyAsync(client, $"/api/statblocks/{slug}/export.md");
        var withSkills = await BodyAsync(client, $"/api/statblocks/{slug}/export.md?talents=true");

        Assert.NotEqual(plain, withSkills);
    }

    [Fact]
    public async Task ExportMd_SpecialRulesAlwaysFull()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var d = await client.GetFromJsonAsync<JsonElement>("/api/statblocks/skeleton");
        var rule = d.GetProperty("specialRules").EnumerateArray().First(r => r.GetProperty("text").GetString()!.Length > 0);
        var md = await BodyAsync(client, "/api/statblocks/skeleton/export.md");

        Assert.Contains(rule.GetProperty("text").GetString()!, md);
    }

    [Fact]
    public async Task ExportMd_UnknownSlug_404()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var r = await client.GetAsync("/api/statblocks/no-such-thing/export.md");

        Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);
        Assert.Contains("statblock_not_found", await r.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task ExportMd_ContentTypeAndFileName()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var r = await client.GetAsync("/api/statblocks/skeleton/export.md");

        Assert.Equal("text/markdown; charset=utf-8", r.Content.Headers.ContentType!.ToString());
        Assert.Equal("skeleton.md", r.Content.Headers.ContentDisposition!.FileName);
    }

    [Fact]
    public async Task BestiaryExportTxt_Returns200TextPlain()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var r = await client.GetAsync("/api/statblocks/skeleton/export.txt");

        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("text/plain; charset=utf-8", r.Content.Headers.ContentType!.ToString());
        Assert.Equal("skeleton.txt", r.Content.Headers.ContentDisposition!.FileName);
        var txt = await r.Content.ReadAsStringAsync();
        Assert.StartsWith("SKELETON", txt);
        Assert.DoesNotContain("**", txt);
        Assert.DoesNotContain("|", txt);
    }

    [Fact]
    public async Task ExportMd_ListsLoreSpells()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var d = await client.GetFromJsonAsync<JsonElement>("/api/statblocks/lahmian");
        var md = await BodyAsync(client, "/api/statblocks/lahmian/export.md");

        var spells = d.GetProperty("lores").EnumerateArray().SelectMany(l => l.GetProperty("spells").EnumerateArray()).ToList();
        Assert.NotEmpty(spells);
        Assert.All(spells, s => Assert.Contains(s.GetProperty("name").GetString()!, md));
    }

    [Fact]
    public void Adapter_WeaponDamage_IsTheBareResolvedBonus_FormulaOnlyWhenUnresolved()
    {
        StatBlockWeaponDto W(int? dmg) => new(0, "w", "W", "Melee", "SB", null, null, false, null, null, [], dmg, null, "W");
        var md = CompactCardWriter.Write(CompactCard.From(Block([W(0), W(-1), W(null)])), Off, plain: false);

        Assert.Contains("W (WS **41**, Dmg **0**), W (WS **41**, Dmg **-1**), W (WS **41**, Dmg **1d10+SB**)", md);
    }

    [Fact]
    public void Adapter_BestiaryIdentity_RaceAndCareer_OrNull()
    {
        var withBoth = Block([]) with { Race = new RaceRef("human", "Human"), Career = new CareerRef("watchman", CareerRef.Career) };

        Assert.Equal("Human, Watchman", CompactCard.From(withBoth).Identity);
        Assert.Equal("Human", CompactCard.From(withBoth with { Career = null }).Identity);
        Assert.Null(CompactCard.From(Block([])).Identity);
    }

    [Fact]
    public async Task Detail_CarriesTheServerBuiltIdentity_TheCardShows()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var d = await client.GetFromJsonAsync<JsonElement>("/api/statblocks/lahmian");

        // Same helper as the card: whatever the detail says is what the card prints under the name.
        var race = d.GetProperty("race");
        var career = d.GetProperty("career");
        var expected = CharacterStatBlockProjection.BestiaryIdentity(
            race.ValueKind == JsonValueKind.Null ? null : new RaceRef(race.GetProperty("slug").GetString()!, race.GetProperty("name").GetString()!),
            career.ValueKind == JsonValueKind.Null ? null : new CareerRef(career.GetProperty("slug").GetString()!, CareerRef.Career));
        Assert.Equal(expected, d.GetProperty("identity").GetString());
        if (expected is not null)
        {
            Assert.Contains($"*{expected}*", await BodyAsync(client, "/api/statblocks/lahmian/export.md"));
        }
    }

    private static readonly ExportDescriptions Off = new(false, false, false);

    [Fact]
    public void ExportMd_SpecialQuality_ShowsTheWeaponsOwnRuleText_WhenQualitiesTicked()
    {
        var shield = new StatBlockWeaponDto(0, "shield", "Shield", "Melee", "SB-2", null, null, false, null, null,
            [new WeaponQualityDto("special", "Special", "See the weapon description.", "CRB")], -1,
            "Due to its size, a shield parries well.", "Shield");
        var md = CompactCardWriter.Write(CompactCard.From(Block([shield])), new(false, true, false), plain: false);

        Assert.Contains("Special: Due to its size, a shield parries well.", md);
        Assert.Contains("Shield (WS **41**, Dmg **-1**; Special)", md);
        Assert.DoesNotContain("See the weapon description", md);
    }

    [Fact]
    public void ExportMd_WeaponUsesDisplayName()
    {
        var sword = new StatBlockWeaponDto(0, "hand-weapon", "Hand Weapon (sword etc.)", "Melee", "SB", null, null, false,
            null, "Sword", [], 3, null, "Hand Weapon (Sword)");
        var md = CompactCardWriter.Write(CompactCard.From(Block([sword])), Off, plain: false);

        Assert.Contains("Hand Weapon (Sword) (WS **41**, Dmg **3**)", md);
        Assert.DoesNotContain("etc.", md);
    }

    private sealed class FakeImageRenderer(params ImageOutcome[] outcomes) : IStatBlockImageRenderer
    {
        private readonly Queue<ImageOutcome> _outcomes = new(outcomes);

        public List<(string Slug, ExportDescriptions Show, string? Books)> Calls { get; } = [];

        public Task<ImageOutcome> RenderAsync(string slug, ExportDescriptions show, string? books,
            KeyValuePair<string, string>? sessionCookie, CancellationToken ct)
        {
            Calls.Add((slug, show, books));
            return Task.FromResult(_outcomes.Dequeue());
        }
    }

    private HttpClient ImageClient(FakeImageRenderer renderer) =>
        new ApiFactory(fixture.ConnectionString)
            .WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IStatBlockImageRenderer>(renderer)))
            .CreateClient();

    private static readonly byte[] Png = [0x89, (byte)'P', (byte)'N', (byte)'G'];

    [Fact]
    public async Task ImageEndpoint_RendererFails_503Envelope_NotCached()
    {
        var renderer = new FakeImageRenderer(ImageOutcome.Fail("down"), ImageOutcome.Ok(Png));
        var client = ImageClient(renderer);

        var failed = await client.GetAsync("/api/statblocks/skeleton/export.png");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, failed.StatusCode);
        var envelope = JsonDocument.Parse(await failed.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal("image_unavailable", envelope.GetProperty("code").GetString());
        Assert.Equal("Image export is unavailable right now; the text export still works.",
            envelope.GetProperty("message").GetString());

        // The 503 was not output-cached: the next identical request renders again.
        var ok = await client.GetAsync("/api/statblocks/skeleton/export.png");
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal(2, renderer.Calls.Count);
    }

    [Fact]
    public async Task ImageEndpoint_SuccessIsNotOutputCached()
    {
        var renderer = new FakeImageRenderer(ImageOutcome.Ok(Png), ImageOutcome.Ok(Png));
        var client = ImageClient(renderer);

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/statblocks/skeleton/export.png")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/statblocks/skeleton/export.png")).StatusCode);
        Assert.Equal(2, renderer.Calls.Count);
    }

    [Fact]
    public async Task ImageEndpoint_ForwardsBooksQuery()
    {
        var renderer = new FakeImageRenderer(ImageOutcome.Ok(Png));
        var client = ImageClient(renderer);

        var r = await client.GetAsync("/api/statblocks/skeleton/export.png?talents=true&spells=true&books=WFRPCore,OWB");

        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("image/png", r.Content.Headers.ContentType!.ToString());
        Assert.Equal("skeleton.png", r.Content.Headers.ContentDisposition!.FileName);
        Assert.Equal(Png, await r.Content.ReadAsByteArrayAsync());
        Assert.Equal([("skeleton", new ExportDescriptions(true, false, true), (string?)"WFRPCore,OWB")], renderer.Calls);
    }

    [Fact]
    public async Task ImageEndpoint_UnknownSlug_404_WithoutRendering()
    {
        var renderer = new FakeImageRenderer();
        var client = ImageClient(renderer);

        var r = await client.GetAsync("/api/statblocks/no-such-thing/export.png");

        Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);
        Assert.Contains("statblock_not_found", await r.Content.ReadAsStringAsync());
        Assert.Empty(renderer.Calls);
    }

    private static StatBlockDetailDto Block(IReadOnlyList<StatBlockWeaponDto> weapons) => new(
        "guard", "Guard", "Human", null, null, null, null, null, null, "HL", "CRB",
        new CharacteristicsDto(41, null, 3, 3, 30, 30, 30, 30, 1, 11, 3, 3, 4, 0, 0, 0),
        [], [], weapons, [], [], [], [], []);
}
