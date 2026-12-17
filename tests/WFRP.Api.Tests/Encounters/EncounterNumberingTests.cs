using System.Text.Json.Nodes;
using WFRP.Api.Encounters;
using Xunit;

namespace WFRP.Api.Tests.Encounters;

public class EncounterNumberingTests
{
    private static JsonObject Upgrade(params string[] labels)
    {
        var slots = new JsonArray();
        foreach (var label in labels)
        {
            slots.Add(new JsonObject
            {
                ["label"] = label, ["id"] = $"c{slots.Count}",
                ["ref"] = new JsonObject { ["type"] = "statblock", ["slug"] = "rats" },
            });
        }
        return EncounterMigrations.FromV2(new JsonObject { ["schemaVersion"] = 2, ["combatants"] = slots }).AsObject();
    }

    [Fact]
    public void Distinct_names_and_lone_suffixes_stay_independent()
    {
        var doc = Upgrade("A+B A", "A+B Z", "a+b", "AAB", "A+B 26", "Team A", "Team A B");
        var slots = doc["combatants"]!.AsArray();
        Assert.Equal(new[] { "A+B #1", "A+B #26", "a+b", "AAB", "A+B 26", "Team A #1", "Team A #2" },
            slots.Select(s => s!["label"]!.GetValue<string>()));
        Assert.Equal("A+B #27", EncounterNumbering.Allocate(doc, "A+B"));
        Assert.Equal("a+b #2", EncounterNumbering.Allocate(doc, "a+b"));
        Assert.Equal("a+b #1", slots[2]!["label"]!.GetValue<string>());
    }

    [Fact]
    public void Overlapping_suffixes_do_not_number_a_stranded_label()
    {
        var doc = Upgrade("Team", "Team A", "Team A B");
        Assert.Equal("Team A B", doc["combatants"]![2]!["baseName"]!.GetValue<string>());
        Assert.Equal("Team A B #2", EncounterNumbering.Allocate(doc, "Team A B"));
    }

    [Fact]
    public void Stranded_label_joins_its_own_suffixes_before_counters_are_assigned()
    {
        string[] labels = ["Team", "Team A", "Team A B C", "Team A B D", "Team A B"];
        foreach (var order in new[] { labels, labels.Reverse().ToArray() })
        {
            var doc = Upgrade(order);
            Assert.Equal("Team A B #5", EncounterNumbering.Allocate(doc, "Team A B"));
            var slot = doc["combatants"]![Array.IndexOf(order, "Team A B")]!;
            Assert.Equal("Team A B #1", slot["label"]!.GetValue<string>());
        }
    }

    [Fact]
    public void New_names_are_bare_then_numbered_even_after_emptying_the_roster()
    {
        var doc = Upgrade();
        var slots = doc["combatants"]!.AsArray();
        Assert.Equal("A+B", EncounterNumbering.Allocate(doc, "A+B"));
        Assert.Equal("a+b", EncounterNumbering.Allocate(doc, "a+b"));
        slots.Add(new JsonObject { ["baseName"] = "A+B", ["label"] = "A+B" });
        Assert.Equal("A+B #2", EncounterNumbering.Allocate(doc, "A+B"));
        Assert.Equal("A+B #1", slots[0]!["label"]!.GetValue<string>());
        slots.Clear();
        Assert.Equal("A+B #3", EncounterNumbering.Allocate(doc, "A+B"));
    }

    [Fact]
    public void Overflow_does_not_wrap_or_mutate_the_document()
    {
        var doc = Upgrade("Rat", "Rat 2147483647");
        var before = doc.DeepClone();
        Assert.Throws<OverflowException>(() => EncounterNumbering.Allocate(doc, "Rat"));
        Assert.True(JsonNode.DeepEquals(before, doc));
    }
}
