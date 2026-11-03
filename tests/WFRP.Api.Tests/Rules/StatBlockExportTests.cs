using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Export;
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

        Assert.Contains("## Skills", md);
        Assert.DoesNotContain(skill, md);
        Assert.DoesNotContain(talent, md);
    }

    [Fact]
    public async Task ExportMd_SkillsTrue_IncludesDescriptions()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (slug, skill, talent) = await FindAsync(client);
        var md = await BodyAsync(client, $"/api/statblocks/{slug}/export.md?skills=true");

        Assert.Contains(skill, md);
        Assert.DoesNotContain(talent, md);
        Assert.Contains(talent, await BodyAsync(client, $"/api/statblocks/{slug}/export.md?talents=true"));
    }

    [Fact]
    public async Task ExportMd_DifferentFlags_DifferentBodies()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (slug, _, _) = await FindAsync(client);
        var plain = await BodyAsync(client, $"/api/statblocks/{slug}/export.md");
        var withSkills = await BodyAsync(client, $"/api/statblocks/{slug}/export.md?skills=true");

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
    public void ExportMd_WeaponQualitiesNamesOnly_SpecialRuleShown()
    {
        var shield = new StatBlockWeaponDto(0, "shield", "Shield", "Melee", "SB-2", null, null, false, null, null,
            [new WeaponQualityDto("special", "Special", "See the weapon description.", "CRB")], -1,
            "Due to its size, a shield parries well.");
        var md = StatBlockMarkdownWriter.Write(Block([shield]), false, false);

        Assert.Contains("Special: Due to its size, a shield parries well.", md);
        Assert.Contains("Special", md);
        Assert.DoesNotContain("See the weapon description", md);
        Assert.Contains("WS 41%", md);
        Assert.Contains("Dmg 1d10-1", md);
    }

    private static StatBlockDetailDto Block(IReadOnlyList<StatBlockWeaponDto> weapons) => new(
        "guard", "Guard", "Human", null, null, null, null, null, null, "HL", "CRB",
        new CharacteristicsDto(41, null, 3, 3, 30, 30, 30, 30, 1, 11, 3, 3, 4, 0, 0, 0),
        [], [], weapons, [], [], [], [], []);
}
