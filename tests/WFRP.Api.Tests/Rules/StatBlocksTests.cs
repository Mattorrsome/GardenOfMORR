using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class StatBlocksTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task KindFilter_NarrowsToExactlyThatKind()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?kind=Animal");

        Assert.NotEmpty(statBlocks);
        Assert.All(statBlocks, s => Assert.Equal("Animal", s.GetProperty("kind").GetString()));
    }

    [Fact]
    public async Task FactionFilter_NarrowsToExactlyThatFaction()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?faction=Chaos");

        Assert.NotEmpty(statBlocks);
        Assert.All(statBlocks, s => Assert.Equal("Chaos", s.GetProperty("faction").GetString()));
    }

    [Fact]
    public async Task KindFilter_TreatsLikeWildcardsAsLiteralCharacters()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        // A LIKE-semantics bug would let '%' match every row instead of zero.
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?kind=%");

        Assert.Empty(statBlocks);
    }

    [Fact]
    public async Task FreeTextSearch_TreatsALiteralPercentAsALiteralCharacter_NotAWildcard()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        // Unescaped, a bare '%' becomes the pattern '%%%' and matches every name. Escaped, it
        // requires a literal '%' character in the name — which no stat block has.
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks?q=%25");

        Assert.Empty(statBlocks);
    }

    [Theory]
    [InlineData("/api/statblocks")]
    [InlineData("/api/statblocks?kind=Benchmark")]
    public async Task List_NeverIncludesTheBenchmarkSoldier(string path)
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, path);

        Assert.DoesNotContain(statBlocks, s => s.GetProperty("kind").GetString() == "Benchmark");
    }

    [Fact]
    public async Task Detail_404sForTheBenchmarkSoldier()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var response = await client.GetAsync("/api/statblocks/johann-schmidt-well-trained-imperial-soldier");

        Assert.Equal(System.Net.HttpStatusCode.NotFound, response.StatusCode);
    }

    // ---- story 30b: lores and spells ---------------------------------------------------------

    [Fact]
    public async Task Necrarch_CarriesItsTwoLoresWithTheirSpells_AndItsTwoLesserMagicSpells()
    {
        var statBlock = await GetDetailAsync("necrarch");

        var lores = statBlock.GetProperty("lores").EnumerateArray().ToList();
        Assert.Equal(["the-lore-of-necromancy", "wfrpcore:petty-magic-arcane"], lores.Select(l => l.GetProperty("slug").GetString()));
        Assert.Equal([10, 6], lores.Select(l => l.GetProperty("spells").GetArrayLength()));
        Assert.Equal("The Lore of Necromancy", lores[0].GetProperty("name").GetString());

        var spells = statBlock.GetProperty("spells").EnumerateArray().ToList();
        Assert.Equal(["dispel", "magic-lock"], spells.Select(s => s.GetProperty("slug").GetString()));

        foreach (var spell in lores.SelectMany(l => l.GetProperty("spells").EnumerateArray()).Concat(spells))
        {
            Assert.True(spell.GetProperty("castingNumber").GetInt32() > 0);
            Assert.False(string.IsNullOrWhiteSpace(spell.GetProperty("castingTime").GetString()));
            Assert.False(string.IsNullOrWhiteSpace(spell.GetProperty("description").GetString()));
            Assert.False(string.IsNullOrWhiteSpace(spell.GetProperty("lore").GetString()));
            foreach (var field in new[] { "name", "range", "target", "duration", "ingredient", "ingredientBonus" })
            {
                Assert.True(spell.TryGetProperty(field, out _), $"'{field}' was omitted");
            }
        }

        Assert.Equal("Lesser Magic", spells[0].GetProperty("lore").GetString());
    }

    [Theory]
    [InlineData("carstein", 1)]
    [InlineData("lahmian", 1)]
    [InlineData("blood-dragon", 0)]
    [InlineData("strigoi", 0)]
    [InlineData("horrors-of-tzeentch", 0)]
    [InlineData("bandit", 0)]
    public async Task LoresAndSpells_AreAlwaysPresentArrays(string slug, int loreCount)
    {
        var statBlock = await GetDetailAsync(slug);

        Assert.Equal(JsonValueKind.Array, statBlock.GetProperty("lores").ValueKind);
        Assert.Equal(JsonValueKind.Array, statBlock.GetProperty("spells").ValueKind);
        Assert.Equal(loreCount, statBlock.GetProperty("lores").GetArrayLength());
        Assert.Equal(0, statBlock.GetProperty("spells").GetArrayLength());
    }

    // ---- natural weapons: own rows, per-creature damage override (2026-11-02) ----------------

    [Theory]
    [InlineData("bestigor", "SB")]
    [InlineData("gor", "SB-1")]
    public async Task Detail_NaturalWeapon_CarriesTheCreaturesOwnPrintedDamage(string slug, string damage)
    {
        var statBlock = await GetDetailAsync(slug);

        var horns = statBlock.GetProperty("weapons").EnumerateArray().Single(w => w.GetProperty("slug").GetString() == "horns");
        Assert.Equal(damage, horns.GetProperty("damageFormula").GetString());
        Assert.Equal(JsonValueKind.Null, horns.GetProperty("note").ValueKind);
    }

    [Fact]
    public async Task Detail_HandWeapon_KeepsItsNote()
    {
        var statBlock = await GetDetailAsync("bandit");

        var weapon = statBlock.GetProperty("weapons").EnumerateArray().Single(w => w.GetProperty("slug").GetString() == "hand-weapon");
        Assert.Equal("Sword", weapon.GetProperty("note").GetString());
    }

    // ---- skill totals: talent and special-rule bonuses (2026-11-03) -------------------------------

    [Theory]
    [InlineData("intimidate", 20, 61)] // +10 printed, +10 Menacing
    [InlineData("silent-move", 20, null)] // Silent as the Beasts of the Woods
    [InlineData("concealment", 10, null)]
    public async Task Detail_Skill_FoldsAlwaysOnBonusesIntoItsTotal(string slug, int bonus, int? total)
    {
        var statBlock = await GetDetailAsync("bestigor");

        var skill = statBlock.GetProperty("skills").EnumerateArray().Single(s => s.GetProperty("slug").GetString() == slug);
        Assert.Equal(bonus, skill.GetProperty("bonus").GetInt32());
        if (total is int t)
        {
            Assert.Equal(t, skill.GetProperty("effectiveValue").GetInt32());
        }
    }

    [Fact]
    public async Task Detail_ConditionalTalent_CarriesItsOwnLines()
    {
        var statBlock = await GetDetailAsync("gor");

        var rover = statBlock.GetProperty("talents").EnumerateArray().Single(t => t.GetProperty("slug").GetString() == "rover");
        var lines = rover.GetProperty("lines").EnumerateArray().ToList();
        Assert.Equal(2, lines.Count);
        Assert.All(lines, l => Assert.Equal("rural", l.GetProperty("condition").GetString()));
        Assert.Equal(["Concealment", "Silent Move"], lines.Select(l => l.GetProperty("skill").GetString()));
    }

    [Fact]
    public async Task Detail_Gor_SilentAsTheBeasts_HasTestBonusesAndNoLines()
    {
        var statBlock = await GetDetailAsync("gor");

        var rule = statBlock.GetProperty("specialRules").EnumerateArray()
            .Single(r => r.GetProperty("slug").GetString() == "silent-as-the-beasts-of-the-woods");
        Assert.True(rule.GetProperty("hasTestBonuses").GetBoolean());
        Assert.Equal(0, rule.GetProperty("lines").GetArrayLength());
    }

    [Fact]
    public async Task Detail_ConditionalSpecialRule_CarriesACharacteristicLine()
    {
        var statBlock = await GetDetailAsync("night-goblin");

        var rule = statBlock.GetProperty("specialRules").EnumerateArray().Single(r => r.GetProperty("slug").GetString() == "night-goblins");
        var line = rule.GetProperty("lines")[0];
        Assert.Equal(JsonValueKind.Null, line.GetProperty("skill").ValueKind);
        Assert.Equal("WS", line.GetProperty("characteristic").GetString());
        Assert.Equal(5, line.GetProperty("bonus").GetInt32());
        Assert.Equal(30, line.GetProperty("total").GetInt32());
        Assert.Equal("vs Dwarfs", line.GetProperty("condition").GetString());
    }

    [Theory]
    [InlineData("ungor", "Ungor", "Routine", "chaos-mutations-ungors-and-brays,silent-as-the-beasts-of-the-woods")]
    [InlineData("bray", "Bray", "Routine", "chaos-mutations-ungors-and-brays,silent-as-the-beasts-of-the-woods")]
    [InlineData("goblin", "Goblin", "Easy", "animosity-goblins-and-night-goblins,elveses-is-scary")]
    [InlineData("night-goblin", "Night Goblin", "Easy", "animosity-goblins-and-night-goblins,elveses-is-scary,night-goblins")]
    [InlineData("night-goblin-fanatic", "Night Goblin Fanatic", "Routine",
        "animosity-goblins-and-night-goblins,elveses-is-scary,night-goblins,night-goblin-fanatics")]
    public async Task Detail_SplitEntry_CarriesOnlyItsOwnRules(string slug, string name, string margin, string rules)
    {
        var statBlock = await GetDetailAsync(slug);

        Assert.Equal(name, statBlock.GetProperty("name").GetString());
        Assert.Equal(margin, statBlock.GetProperty("slaughterMarginPrinted").GetString());
        Assert.Equal(rules.Split(',').Order(), statBlock.GetProperty("specialRules").EnumerateArray().Select(r => r.GetProperty("slug").GetString()).Order());
    }

    [Theory]
    [InlineData("ungor-and-bray")]
    [InlineData("goblin-and-night-goblin")]
    public async Task Detail_CombinedEntryIsGone(string slug)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync($"/api/statblocks/{slug}");
        Assert.Equal(System.Net.HttpStatusCode.NotFound, response.StatusCode);
    }

    private async Task<JsonElement> GetDetailAsync(string slug)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync($"/api/statblocks/{slug}");
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
}
