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

    // Legacy labels made entirely of whitespace are valid and must remain readable.
    internal static string BaseName(string name) => string.IsNullOrWhiteSpace(name) ? name : name.Trim();

    internal static void Initialize(JsonObject document, IEnumerable<JsonObject> combatants)
    {
        var counters = new JsonObject();
        document["nameCounters"] = counters;
        var entries = new List<(JsonNode Slot, string Label, string Base, int Position)>();
        foreach (var slot in combatants)
        {
            if (slot["ref"]?["type"]?.GetValue<string>() is not { } type ||
                slot["label"]?.GetValue<string>() is not { } original)
                throw new InvalidOperationException("Missing combatant reference type or label.");

            if (type == "manual")
            {
                slot["baseName"] = null;
                continue;
            }

            var label = BaseName(original);
            var (name, position) = LegacyPosition(label);
            entries.Add((slot, label, name, position));
        }

        // Resolve shorter prefixes first. An isolated suffix becomes a bare name
        // and can itself complete a longer group, regardless of roster order.
        var bare = new HashSet<string>(StringComparer.Ordinal);
        foreach (var candidate in entries.GroupBy(e => e.Base).OrderBy(g => g.Key.Length))
        {
            if (candidate.Count() == 1 && !bare.Contains(candidate.Key))
                bare.Add(candidate.Single().Label);
        }

        foreach (var group in entries.GroupBy(e => bare.Contains(e.Label) ? e.Label : e.Base))
        {
            var name = group.Key;
            var highest = group.Max(e => e.Label == name ? 1 : e.Position);
            var used = new HashSet<int>();
            foreach (var entry in group)
            {
                entry.Slot["baseName"] = name;
                if (group.Count() == 1)
                    continue;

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
