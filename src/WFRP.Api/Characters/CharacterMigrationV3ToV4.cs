using System.Text.Json.Nodes;
using WFRP.Rules.Advancement;

namespace WFRP.Api.Characters;

/// <summary>v3 → v4 (2026-11-17 advancement design, goal 13): every career entry gains its purchase
/// log. Registered in <c>Program.cs</c> once the rules DB is open, because telling an ordinary career
/// from a creature career needs the creature career slugs.</summary>
public static class CharacterMigrationV3ToV4
{
    /// <summary>Every entry gets <c>purchases: []</c>, except an NPC with exactly one ordinary career:
    /// its characteristic advances above its Free Advance become 0-XP characteristic purchases, so it
    /// can be reset (no NPC ever paid XP). A creature career's flat bonus is never converted (decided 16).</summary>
    public static JsonNode Transform(JsonNode document, IReadOnlySet<string> creatureCareerSlugs)
    {
        var obj = document.AsObject();
        obj["schemaVersion"] = 4;
        var history = obj["careerHistory"] as JsonArray ?? [];
        foreach (var entry in history.OfType<JsonObject>())
        {
            entry["purchases"] = new JsonArray();
        }

        if (obj["kind"]?.GetValue<string>() == "npc" && history is [JsonObject only]
            && only["careerSlug"]?.GetValue<string>() is { } slug && !creatureCareerSlugs.Contains(slug))
        {
            var advances = obj["advances"] as JsonObject;
            var freeAdvance = obj["freeAdvance"]?.GetValue<string>();
            var purchases = only["purchases"]!.AsArray();
            foreach (var key in Enum.GetValues<AdvanceKey>())
            {
                var step = AdvanceKeys.StepFor(key);
                var total = advances?[key.ToString()] is JsonValue v && v.TryGetValue<int>(out var amount) ? amount : 0;
                var bought = (total - (freeAdvance == key.ToString() ? step : 0)) / step;
                for (var i = 0; i < bought; i++)
                {
                    purchases.Add(new JsonObject { ["kind"] = "characteristic", ["target"] = key.ToString(), ["spec"] = null, ["xp"] = 0 });
                }
            }
        }

        return obj;
    }
}
