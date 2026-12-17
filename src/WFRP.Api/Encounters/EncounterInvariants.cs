using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Encounters;

/// <summary>
/// The write-time invariants <c>encounter.v3.schema.json</c> cannot express (data-model.md §2.4, plus initiative order),
/// all the writer's. Runs AFTER the schema, so the shape is known; each check is still defensive.
/// </summary>
public static partial class EncounterInvariants
{
    /// <summary>Wound-derived state is never stored in conditions[] (`Combat.md:210-213`). Stunned and Helpless come
    /// from critical effects and circumstance, cannot be derived, and are legal free text (decided 2026-10-02).</summary>
    private static readonly string[] DerivedConditions = ["lightly wounded", "heavily wounded"];

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]00:?00)$")]
    private static partial Regex Iso8601Utc();

    /// <summary>Whole-document edits can drop slots but only the add routes issue identities and numbers.</summary>
    public static ErrorEnvelope? ValidateEdit(JsonElement stored, JsonElement edited)
    {
        // JsonElement.DeepEquals treats 2.0 and 2 as equal, but allocation requires an Int32 token.
        var counters = edited.GetProperty("nameCounters");
        if (!JsonElement.DeepEquals(stored.GetProperty("nameCounters"), counters)
            || counters.EnumerateObject().Any(counter => !counter.Value.TryGetInt32(out _)))
            return new("invalid_numbering", "Combatant counters cannot be edited.", "nameCounters");

        var originals = stored.GetProperty("combatants").EnumerateArray()
            .ToDictionary(slot => slot.GetProperty("id").GetString()!, StringComparer.Ordinal);
        foreach (var slot in edited.GetProperty("combatants").EnumerateArray())
        {
            if (!originals.TryGetValue(slot.GetProperty("id").GetString()!, out var original)
                || !JsonElement.DeepEquals(slot.GetProperty("ref"), original.GetProperty("ref"))
                || !JsonElement.DeepEquals(slot.GetProperty("baseName"), original.GetProperty("baseName"))
                || (slot.GetProperty("ref").GetProperty("type").GetString() != "manual"
                    && slot.GetProperty("label").GetString() != original.GetProperty("label").GetString()))
                return new("invalid_numbering", "Use Add combatants to create or replace combatants.", "combatants");
        }
        return null;
    }

    public static IReadOnlyList<ErrorEnvelope> Validate(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object)
        {
            return [];
        }

        var errors = new List<ErrorEnvelope>();
        var combatants = root.TryGetProperty("combatants", out var c) && c.ValueKind == JsonValueKind.Array ? c : default;
        var count = combatants.ValueKind == JsonValueKind.Array ? combatants.GetArrayLength() : 0;

        // (b) combatants non-empty implies activeIndex < length (empty with 0 is legal).
        if (count > 0 && root.TryGetProperty("activeIndex", out var active) && active.TryGetInt32(out var index) && index >= count)
        {
            errors.Add(new ErrorEnvelope("active_index_out_of_range",
                $"activeIndex {index} must be below the number of combatants ({count}).", "activeIndex"));
        }

        // Run mode in combat is where every initiative must be set; Edit mode may hold nulls mid-fight.
        var running = root.TryGetProperty("mode", out var mode) && mode.ValueKind == JsonValueKind.String && mode.GetString() == "run"
            && root.TryGetProperty("phase", out var phase) && phase.ValueKind == JsonValueKind.String && phase.GetString() == "combat";
        int? previous = null;
        var seenNull = false;

        var ids = new HashSet<string>(StringComparer.Ordinal);
        var i = 0;
        foreach (var combatant in combatants.ValueKind == JsonValueKind.Array ? combatants.EnumerateArray() : [])
        {
            var at = $"combatants[{i}]";

            // (f) order IS initiative order: non-null initiatives non-increasing, every null after every non-null.
            int? initiative = combatant.TryGetProperty("initiative", out var init)
                && init.ValueKind == JsonValueKind.Number && init.TryGetInt32(out var n) ? n : null;
            if (initiative is { } value && (seenNull || value > previous))
            {
                errors.Add(new ErrorEnvelope("initiative_order",
                    $"Combatants are kept in initiative order, highest first and unset last; {at} ({value}) is out of place.",
                    $"{at}.initiative"));
            }

            // (g) everyone has an initiative once Run mode is in combat, except manual entries, which may stay blank.
            var manual = combatant.TryGetProperty("ref", out var reference) && reference.ValueKind == JsonValueKind.Object
                && reference.TryGetProperty("type", out var type) && type.ValueKind == JsonValueKind.String && type.GetString() == "manual";
            if (initiative is null && running && !manual)
            {
                errors.Add(new ErrorEnvelope("initiative_missing",
                    $"{at} needs an initiative before combat runs.",
                    $"{at}.initiative"));
            }

            seenNull |= initiative is null;
            previous = initiative ?? previous;

            // (c) ids unique within the document.
            if (combatant.TryGetProperty("id", out var idElement) && idElement.GetString() is { } id && !ids.Add(id))
            {
                errors.Add(new ErrorEnvelope("duplicate_combatant_id", $"Combatant id '{id}' is used more than once.", $"{at}.id"));
            }

            // (a) 0 <= wounds.current <= wounds.max (the lower bound is the schema's `minimum: 0`; re-checked here).
            if (combatant.TryGetProperty("wounds", out var wounds)
                && wounds.TryGetProperty("current", out var current) && current.TryGetInt32(out var cur)
                && wounds.TryGetProperty("max", out var max) && max.TryGetInt32(out var mx)
                && (cur < 0 || cur > mx))
            {
                errors.Add(new ErrorEnvelope("wounds_out_of_bounds",
                    $"wounds.current must be between 0 and wounds.max ({mx}); got {cur}.", $"{at}.wounds.current"));
            }

            // (d) no wound-derived state in conditions[].
            if (combatant.TryGetProperty("conditions", out var conditions) && conditions.ValueKind == JsonValueKind.Array)
            {
                var j = 0;
                foreach (var condition in conditions.EnumerateArray())
                {
                    if (condition.ValueKind == JsonValueKind.String
                        && DerivedConditions.Contains(Normalise(condition.GetString()!), StringComparer.Ordinal))
                    {
                        errors.Add(new ErrorEnvelope("derived_condition",
                            $"'{condition.GetString()!.Trim()}' is derived from wounds and is never written into conditions[].",
                            $"{at}.conditions[{j}]"));
                    }

                    j++;
                }
            }

            i++;
        }

        // (e) every log[].ts is an ISO-8601 UTC instant. Order and append-only are deliberately NOT enforced.
        if (root.TryGetProperty("log", out var log) && log.ValueKind == JsonValueKind.Array)
        {
            var k = 0;
            foreach (var line in log.EnumerateArray())
            {
                if (line.TryGetProperty("ts", out var ts) && ts.ValueKind == JsonValueKind.String
                    && !IsUtcInstant(ts.GetString()!))
                {
                    errors.Add(new ErrorEnvelope("invalid_log_timestamp",
                        $"log[{k}].ts must be an ISO-8601 UTC instant (e.g. 2026-10-02T21:14:00Z).", $"log[{k}].ts"));
                }

                k++;
            }
        }

        return errors;
    }

    private static string Normalise(string value) => Whitespace().Replace(value.Trim(), " ").ToLowerInvariant();

    private static bool IsUtcInstant(string value) =>
        Iso8601Utc().IsMatch(value)
        && DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
}
