using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Derived;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

[Collection(PostgresCollection.Name)]
public class EnrichmentTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task AbsentCharacteristic_IsJsonNull_NeverZero_NeverOmitted()
    {
        var characteristics = (await GetAsync("/api/statblocks/skeleton")).GetProperty("characteristics");

        foreach (var absent in new[] { "int", "wp", "fel" })
        {
            Assert.True(characteristics.TryGetProperty(absent, out var value), $"'{absent}' was omitted");
            Assert.Equal(JsonValueKind.Null, value.ValueKind);
        }

        Assert.Equal(25, characteristics.GetProperty("ws").GetInt32());
    }

    [Fact]
    public async Task GenuineZeroCharacteristic_StaysZero_AndIsDistinctFromAbsent()
    {
        var characteristics = (await GetAsync("/api/statblocks/zombie")).GetProperty("characteristics");

        Assert.Equal(JsonValueKind.Number, characteristics.GetProperty("bs").ValueKind);
        Assert.Equal(0, characteristics.GetProperty("bs").GetInt32());
        Assert.Equal(JsonValueKind.Null, characteristics.GetProperty("int").ValueKind);
    }

    [Fact]
    public async Task SkillEffectiveValue_IsCharacteristicPlusMastery_FromTheCore()
    {
        var statBlock = await GetAsync("/api/statblocks/banshee");
        var characteristics = statBlock.GetProperty("characteristics");

        var skills = statBlock.GetProperty("skills").EnumerateArray().ToList();
        Assert.NotEmpty(skills);

        foreach (var skill in skills)
        {
            var characteristic = characteristics.GetProperty(skill.GetProperty("characteristic").GetString()!.ToLowerInvariant());
            var effective = skill.GetProperty("effectiveValue");

            if (characteristic.ValueKind == JsonValueKind.Null)
            {
                Assert.Equal(JsonValueKind.Null, effective.ValueKind);
                continue;
            }

            Assert.Equal(
                WFRP.Rules.Derived.Characteristics.EffectiveSkillValue(
                    characteristic.GetInt32(), skill.GetProperty("bonus").GetInt32()),
                effective.GetInt32());
        }

        // A concrete worked case, so the assertion above cannot pass vacuously.
        var perception = skills.Single(s => s.GetProperty("slug").GetString() == "perception");
        Assert.Equal(20, perception.GetProperty("mastery").GetInt32());
        Assert.Equal(45, perception.GetProperty("effectiveValue").GetInt32());
    }

    [Fact]
    public async Task SpecialRules_AreResolvedToFullText_AcrossEveryStatBlock()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (statBlocks, _) = await BookFilterTests.ListAsync(client, "/api/statblocks");

        var sawARule = false;
        foreach (var slug in statBlocks.Select(s => s.GetProperty("slug").GetString()!))
        {
            var body = await client.GetStringAsync($"/api/statblocks/{slug}");

            // The books cross-reference each other (`*Blood Drain:* See Blood Dragon Vampire for
            // rules.`). The API returns the rule, never the pointer.
            Assert.DoesNotContain("for rules", body, StringComparison.OrdinalIgnoreCase);

            using var document = JsonDocument.Parse(body);
            foreach (var rule in document.RootElement.GetProperty("specialRules").EnumerateArray())
            {
                sawARule = true;
                Assert.False(string.IsNullOrWhiteSpace(rule.GetProperty("text").GetString()));
            }
        }

        Assert.True(sawARule, "no stat block carried a special rule — the assertion proved nothing");
    }

    [Fact]
    public async Task Weapons_FlagNaturalWeapons()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (weapons, _) = await BookFilterTests.ListAsync(client, "/api/weapons");
        var bySlug = weapons.ToDictionary(w => w.GetProperty("slug").GetString()!, w => w.GetProperty("natural").GetBoolean());
        Assert.True(bySlug["claws"]);
        Assert.False(bySlug["dagger"]);
    }

    [Fact]
    public async Task WeaponQualities_CarryTheirDescriptions()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (weapons, _) = await BookFilterTests.ListAsync(client, "/api/weapons");

        var qualities = weapons
            .SelectMany(w => w.GetProperty("qualities").EnumerateArray())
            .ToList();

        Assert.NotEmpty(qualities);
        Assert.All(qualities, q => Assert.False(string.IsNullOrWhiteSpace(q.GetProperty("description").GetString())));
    }

    [Fact]
    public async Task WeaponQualities_SurviveABookFilter_EvenWhenTheQualityLivesInAnExcludedBook()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (unfiltered, _) = await BookFilterTests.ListAsync(client, "/api/weapons");
        var qualityCountBySlug = unfiltered.ToDictionary(
            w => w.GetProperty("slug").GetString()!, w => w.GetProperty("qualities").GetArrayLength());

        var sawAWeapon = false;
        foreach (var book in new[] { "WFRPCore", "NDM", "OWB" })
        {
            var (filtered, _) = await BookFilterTests.ListAsync(client, $"/api/weapons?books={book}");
            foreach (var weapon in filtered)
            {
                sawAWeapon = true;
                var slug = weapon.GetProperty("slug").GetString()!;
                // A weapon's quality descriptions must resolve in full regardless of which book the
                // qualities themselves are printed in — dropping the cross-book seam would silently
                // empty this array only under an active filter, never unfiltered.
                Assert.Equal(qualityCountBySlug[slug], weapon.GetProperty("qualities").GetArrayLength());
            }
        }

        Assert.True(sawAWeapon, "no weapon was returned under any book filter — the assertion proved nothing");
    }

    [Fact]
    public async Task StatBlockCareerReference_IsTagged_NeverABareSlug()
    {
        var career = (await GetAsync("/api/statblocks/bandit")).GetProperty("career");

        Assert.Equal("outlaw", career.GetProperty("slug").GetString());
        Assert.Equal("career", career.GetProperty("kind").GetString());
    }

    [Fact]
    public async Task RaceReference_IsSlugAndName_NeverABareDisplayString()
    {
        var race = (await GetAsync("/api/statblocks/bandit")).GetProperty("race");

        Assert.Equal("human", race.GetProperty("slug").GetString());
        Assert.Equal("Human", race.GetProperty("name").GetString());
    }

    [Fact]
    public async Task UnknownStatBlock_Is404WithTheErrorEnvelope()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var response = await factory.CreateClient().GetAsync("/api/statblocks/no-such-creature");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("statblock_not_found", body.GetProperty("code").GetString());
        Assert.Contains("no-such-creature", body.GetProperty("message").GetString());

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

public class StatBlockWeaponDtoTests
{
    private static StatBlockDetailDto Detail(int? sb, params StatBlockWeapon[] weapons) =>
        new StatBlock
        {
            Slug = "x", Name = "X", SourceBook = new SourceBook { Code = "WFRPCore" },
            Characteristics = new StatBlockCharacteristics { SB = sb }, Weapons = [.. weapons],
        }.ToDetail(null, new Dictionary<string, SkillDef>());

    private static StatBlockWeapon Carried(string formula, string? over = null, string? special = null) =>
        new()
        {
            Weapon = new Weapon { Slug = "w", Name = "W", Class = "Melee", DamageFormula = formula, SpecialRule = special },
            DamageFormula = over,
        };

    [Fact]
    public void ToDetail_SbThree_WeaponDamageResolved()
    {
        Assert.Equal(3, Detail(3, Carried("SB")).Weapons[0].Damage);
        Assert.Equal(2, Detail(3, Carried("SB", "SB-1")).Weapons[0].Damage);
        Assert.Equal(3, Detail(3, Carried("3")).Weapons[0].Damage);
    }

    [Fact]
    public void ToDetail_NullSb_DamageIsNull() => Assert.Null(Detail(null, Carried("SB")).Weapons[0].Damage);

    [Theory]
    [InlineData("Hand Weapon (sword etc.)", "Sword", "Hand Weapon (Sword)")]
    [InlineData("Hand Weapon (sword etc.)", null, "Hand Weapon")]
    [InlineData("Demilance (Cavalry Spear)", null, "Demilance (Cavalry Spear)")]
    public void ToDetail_DisplayName_DropsExampleListAndAppendsNote(string name, string? note, string expected)
    {
        var w = Carried("SB");
        w.Weapon.Name = name;
        w.Note = note;
        Assert.Equal(expected, Detail(3, w).Weapons[0].DisplayName);
    }

    [Fact]
    public void ToDetail_SpecialWeapon_CarriesSpecialRule() =>
        Assert.Equal("Due to the shield", Detail(3, Carried("SB-4", special: "Due to the shield")).Weapons[0].SpecialRule);
}
