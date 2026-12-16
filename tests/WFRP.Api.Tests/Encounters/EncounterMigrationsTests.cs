using System.Text.Json.Nodes;
using WFRP.Api.Encounters;
using Xunit;

namespace WFRP.Api.Tests.Encounters;

/// <summary>The chain is pure and shaped now (nothing is registered for real: v1 has no predecessor).
/// Synthetic high version numbers keep these steps clear of the real chain.</summary>
public class EncounterMigrationsTests
{
    [Fact]
    public void FromV1_PreservesTurnAndHistoryWithoutChangingOriginal()
    {
        var source = JsonNode.Parse("""
            {"schemaVersion":1,"round":4,"activeIndex":1,"log":[{"text":"Rat A"}],
             "combatants":[{"id":"a"},{"id":"b"}]}
            """)!;
        var before = source.DeepClone();
        var upgraded = EncounterMigrations.FromV1(source);
        Assert.True(JsonNode.DeepEquals(before, source));
        Assert.Equal(2, upgraded["schemaVersion"]!.GetValue<int>());
        Assert.Equal("edit", upgraded["mode"]!.GetValue<string>());
        Assert.Equal("setup", upgraded["phase"]!.GetValue<string>());
        Assert.All(upgraded["combatants"]!.AsArray(), s =>
        {
            Assert.True(s!.AsObject().ContainsKey("initiative"));
            Assert.Null(s["initiative"]);
        });
        foreach (var key in new[] { "round", "activeIndex", "log" })
            Assert.True(JsonNode.DeepEquals(before[key], upgraded[key]));
    }

    [Fact]
    public void FromV2_ReservesPositionsBeforeCollisionsAndIgnoresManualEvents()
    {
        var source = JsonNode.Parse("""
            {"schemaVersion":2,"log":[{"text":"Rat A"}],"combatants":[
              {"label":"Rat","ref":{"type":"character"}},
              {"label":"Rat A","ref":{"type":"statblock"}},
              {"label":"Rat C","ref":{"type":"statblock"}},
              {"label":"Rat 27","ref":{"type":"statblock"}},
              {"label":"Team A","ref":{"type":"statblock"}},
              {"label":"Rat B","ref":{"type":"manual"}}]}
            """)!;
        var before = source.DeepClone();
        var upgraded = EncounterMigrations.FromV2(source);
        Assert.True(JsonNode.DeepEquals(before, source));
        Assert.True(JsonNode.DeepEquals(before["log"], upgraded["log"]));
        Assert.Equal(3, upgraded["schemaVersion"]!.GetValue<int>());
        var slots = upgraded["combatants"]!.AsArray();
        Assert.Equal(new[] { "Rat #1", "Rat #28", "Rat #3", "Rat #27", "Team A", "Rat B" },
            slots.Select(s => s!["label"]!.GetValue<string>()));
        Assert.Equal(28, upgraded["nameCounters"]!["Rat"]!.GetValue<int>());
        Assert.Equal(1, upgraded["nameCounters"]!["Team A"]!.GetValue<int>());
        Assert.True(slots[5]!.AsObject().ContainsKey("baseName"));
        Assert.Null(slots[5]!["baseName"]);
    }

    [Fact]
    public void Migrate_AppliesEveryRegisteredStepInOrder()
    {
        EncounterMigrations.Register(70, n => { n["trail"] = "70"; return n; });
        EncounterMigrations.Register(71, n => { n["trail"] = n["trail"] + ">71"; return n; });

        var migrated = EncounterMigrations.Migrate(new JsonObject(), 70, 72);

        Assert.Equal("70>71", migrated["trail"]!.GetValue<string>());
    }

    [Fact]
    public void Migrate_MissingStep_Refuses()
    {
        EncounterMigrations.Register(80, n => n);

        var ex = Assert.Throws<InvalidOperationException>(() => EncounterMigrations.Migrate(new JsonObject(), 80, 82));

        Assert.Contains("81", ex.Message);
    }

    [Fact]
    public void CurrentVersion_IsThree_AndIndependentOfCharacters()
    {
        Assert.Equal(3, EncounterSchemaValidator.CurrentVersion);
        Assert.Equal(4, WFRP.Api.Characters.CharacterSchemaValidator.CurrentVersion);
    }
}
