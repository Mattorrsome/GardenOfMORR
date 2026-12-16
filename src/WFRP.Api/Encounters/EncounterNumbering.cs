using System.Globalization;
using System.Text.Json.Nodes;

namespace WFRP.Api.Encounters;

public static class EncounterNumbering
{
    /// <summary>Allocate immediately before appending the slot. Removing a slot never changes the counters.</summary>
    public static string Allocate(JsonObject document, string baseName)
    {
        var counters = document["nameCounters"]!.AsObject();
        var next = checked((counters[baseName]?.GetValue<int>() ?? 0) + 1);
        counters[baseName] = next;
        if (next == 2)
        {
            var first = document["combatants"]!.AsArray().FirstOrDefault(
                slot => slot!["baseName"]?.GetValue<string>() == baseName);
            if (first is not null)
                first["label"] = $"{baseName} #1";
        }
        return next == 1 ? baseName : $"{baseName} #{next}";
    }

    internal static void Initialize(JsonObject document)
    {
        var counters = new JsonObject();
        document["nameCounters"] = counters;
        var entries = new List<(JsonNode Slot, string Label, string Base, int Position)>();
        foreach (var slot in document["combatants"]!.AsArray())
        {
            if (slot!["ref"]!["type"]!.GetValue<string>() == "manual")
            {
                slot["baseName"] = null;
                continue;
            }

            var original = slot["label"]!.GetValue<string>();
            var label = string.IsNullOrWhiteSpace(original) ? original : original.Trim();
            var (name, position) = LegacyPosition(label);
            entries.Add((slot, label, name, position));
        }

        // A name ending in a letter can itself be the bare predecessor of a longer label.
        var labels = entries.Select(e => e.Label).ToHashSet(StringComparer.Ordinal);
        var groups = entries.ToLookup(e => e.Base);
        foreach (var group in entries.GroupBy(e => labels.Contains(e.Base) || groups[e.Base].Count() > 1 ? e.Base : e.Label))
        {
            // An overlapping prefix can leave a single slot after its predecessor joined a shorter group.
            if (group.Count() == 1)
            {
                var single = group.Single();
                single.Slot["baseName"] = single.Label;
                counters[single.Label] = 1;
                continue;
            }

            var name = group.Key;
            var highest = group.Max(e => e.Label == name ? 1 : e.Position);
            var used = new HashSet<int>();
            foreach (var entry in group)
            {
                entry.Slot["baseName"] = name;
                var position = entry.Label == name ? 1 : entry.Position;
                if (!used.Add(position))
                    position = checked(++highest);
                entry.Slot["label"] = $"{name} #{position}";
            }
            counters[name] = highest;
        }
    }

    private static (string Name, int Position) LegacyPosition(string label)
    {
        var separator = label.LastIndexOf(' ');
        if (separator > 0 && !char.IsWhiteSpace(label[separator - 1]))
        {
            var suffix = label.AsSpan(separator + 1);
            if (suffix is [>= 'A' and <= 'Z'])
                return (label[..separator], suffix[0] - 'A' + 1);
            if (int.TryParse(suffix, NumberStyles.None, CultureInfo.InvariantCulture, out var number) && number >= 27)
                return (label[..separator], number);
        }
        return (label, 1);
    }
}
