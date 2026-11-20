using System.Text.Json.Nodes;
using WFRP.Api.Endpoints.Npcs;

namespace WFRP.Api.Characters;

/// <summary>
/// Writes chosen career trapping options into a saved character, in the row shapes the web's
/// <c>withCareerTrappings</c> (npcDraftAdapter.ts) writes at creation: linked rows into equipment (a career
/// weapon is carried, not in hand), and the printed text the links leave over -- or an unlinked option's
/// whole text -- as a text trapping. Something already held is never added twice.
/// </summary>
internal static class CareerTrappings
{
    public static void Add(JsonObject document, IEnumerable<NpcChoiceGroupOptionDto> chosen)
    {
        var equipment = document["equipment"]!.AsObject();
        foreach (var option in chosen)
        {
            foreach (var item in option.Items ?? [])
            {
                var craftsmanship = item.Craftsmanship ?? "Common";
                if (item.Kind == "weapon" && !HoldsRow(document, item.Kind, item.Slug))
                {
                    equipment["weapons"]!.AsArray().Add(new JsonObject { ["weaponSlug"] = item.Slug, ["craftsmanship"] = craftsmanship, ["equipped"] = false });
                }
                else if (item.Kind == "armour" && !HoldsRow(document, item.Kind, item.Slug))
                {
                    equipment["armour"]!.AsArray().Add(new JsonObject { ["armourSlug"] = item.Slug, ["craftsmanship"] = craftsmanship });
                }
                else if (item.Kind == "trapping" && !HoldsRow(document, item.Kind, item.Slug))
                {
                    equipment["trappings"]!.AsArray().Add(new JsonObject { ["trappingSlug"] = item.Slug, ["quantity"] = item.Quantity });
                }
            }

            if (Text(option) is { } text && !HoldsText(document, text))
            {
                // The text already carries any printed count ("10 Bolts"), so it is quantity 1 (as on the web).
                var texts = document["textTrappings"] as JsonArray ?? (JsonArray)(document["textTrappings"] = new JsonArray());
                texts.Add(new JsonObject { ["text"] = text, ["quantity"] = 1 });
            }
        }
    }

    /// <summary>Whether the character already holds everything the option would give.</summary>
    public static bool Holds(JsonObject document, NpcChoiceGroupOptionDto option) =>
        (option.Items ?? []).All(i => HoldsRow(document, i.Kind, i.Slug)) && (Text(option) is not { } text || HoldsText(document, text));

    /// <summary>The text trapping an option gives: what its links leave over, or an unlinked option's own text.</summary>
    private static string? Text(NpcChoiceGroupOptionDto option) =>
        option.Items is { Count: > 0 } ? option.Remainder
        : option.Slug.StartsWith(CreatureCareerProjection.TextTrappingPrefix, StringComparison.Ordinal)
            ? option.Slug[CreatureCareerProjection.TextTrappingPrefix.Length..] : option.Label;

    private static bool HoldsRow(JsonObject document, string kind, string slug)
    {
        var (list, field) = kind switch
        {
            "weapon" => ("weapons", "weaponSlug"),
            "armour" => ("armour", "armourSlug"),
            _ => ("trappings", "trappingSlug"),
        };
        return document["equipment"]![list]!.AsArray().Any(r => r?[field]?.GetValue<string>() == slug);
    }

    private static bool HoldsText(JsonObject document, string text) =>
        (document["textTrappings"] as JsonArray ?? []).Any(t => string.Equals(t?["text"]?.GetValue<string>(), text, StringComparison.OrdinalIgnoreCase));
}
