using System.Text.Json.Nodes;
using WFRP.Api.Characters;
using Xunit;

namespace WFRP.Api.Tests.Characters;

/// <summary>v3 → v4 (advancement design goal 13): every career gets a purchase log; an existing NPC's
/// ordinary-career advances become 0-XP purchases so it can be reset; a creature career never converts.</summary>
public class CharacterMigrationV3ToV4Tests
{
    private static readonly HashSet<string> CreatureCareers = ["brute", "thrall"];

    private static JsonObject V3(string kind, string freeAdvance, JsonObject advances, params string[] careers) => new()
    {
        ["schemaVersion"] = 3,
        ["kind"] = kind,
        ["advances"] = advances,
        ["freeAdvance"] = freeAdvance,
        ["careerHistory"] = new JsonArray([.. careers.Select(c =>
            (JsonNode)new JsonObject { ["careerSlug"] = c, ["completed"] = false, ["advancesTaken"] = advances.DeepClone() })]),
    };

    private static JsonArray Purchases(JsonNode migrated, int entry = 0) => migrated["careerHistory"]![entry]!["purchases"]!.AsArray();

    [Fact]
    public void Pc_GetsEmptyPurchases()
    {
        var migrated = CharacterMigrationV3ToV4.Transform(V3("pc", "WS", new JsonObject { ["WS"] = 10 }, "outlaw"), CreatureCareers);

        Assert.Equal(4, migrated["schemaVersion"]!.GetValue<int>());
        Assert.Empty(Purchases(migrated));
    }

    [Fact]
    public void Npc_NormalCareer_AdvancesBecomeZeroXpPurchases()
    {
        var migrated = CharacterMigrationV3ToV4.Transform(V3("npc", "WS", new JsonObject { ["WS"] = 10, ["W"] = 1 }, "outlaw"), CreatureCareers);

        Assert.Equal(
            """[{"kind":"characteristic","target":"WS","spec":null,"xp":0},{"kind":"characteristic","target":"W","spec":null,"xp":0}]""",
            Purchases(migrated).ToJsonString());
    }

    [Fact]
    public void Npc_CreatureCareer_NotConverted()
    {
        var migrated = CharacterMigrationV3ToV4.Transform(V3("npc", "WS", new JsonObject { ["S"] = 10 }, "brute"), CreatureCareers);

        Assert.Empty(Purchases(migrated));
    }

    [Fact]
    public void Npc_TwoCareers_NotConverted()
    {
        var migrated = CharacterMigrationV3ToV4.Transform(V3("npc", "WS", new JsonObject { ["WS"] = 10 }, "outlaw", "thief"), CreatureCareers);

        Assert.Empty(Purchases(migrated, 0));
        Assert.Empty(Purchases(migrated, 1));
    }
}
