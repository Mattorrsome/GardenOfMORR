using System.Text.Json;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Characters;

/// <summary>
/// The write-time invariants <c>character.v1.schema.json</c>'s own `$comment` names and cannot
/// express (data-model.md §2.2): every one belongs to the writer, never the schema. Pure — no IO,
/// no dependency on <c>RulesDbContext</c> — so it can run before schema/reference validation and
/// give a human rule-text refusal (AD-3) instead of a generic schema-shaped one. Every check is
/// defensive against a missing/malformed field: a document that fails here is also expected to fail
/// <see cref="CharacterSchemaValidator"/>, which is the authoritative shape check.
/// </summary>
public static class CharacterInvariants
{
    /// <param name="currentWounds">The current W from <see cref="CharacterProfile"/> (Starting Profile
    /// talents included), which the caller resolves; null falls back to base + advances.</param>
    public static IReadOnlyList<ErrorEnvelope> Validate(JsonElement root, int? currentWounds = null)
    {
        // A non-object body (an array, a bare string, ...) has no properties to inspect at all --
        // TryGetProperty throws InvalidOperationException on anything but an object. Defer entirely
        // to CharacterSchemaValidator, which runs next and reports the real "expected object" 400.
        if (root.ValueKind != JsonValueKind.Object)
        {
            return [];
        }

        var errors = new List<ErrorEnvelope>();

        if (root.TryGetProperty("advances", out var advances) && advances.ValueKind == JsonValueKind.Object)
        {
            if (advances.TryGetProperty("IP", out _))
            {
                errors.Add(new ErrorEnvelope("forbidden_advance",
                    "Insanity Points may never be bought with Experience Points.", "advances.IP"));
            }

            if (advances.TryGetProperty("FP", out _))
            {
                errors.Add(new ErrorEnvelope("forbidden_advance",
                    "Fate Points may never be bought with Experience Points.", "advances.FP"));
            }
        }

        // The current W: the caller's, which counts Starting Profile talents (Hardy, 2026-11-17); else base + advances.
        var maxWounds = currentWounds ?? GetInt(root, "baseCharacteristics", "W") + GetInt(root, "advances", "W");
        if (TryGetInt(root, "state", "wounds", out var wounds) && (wounds < 0 || wounds > maxWounds))
        {
            errors.Add(new ErrorEnvelope("wounds_out_of_bounds",
                $"state.wounds must be between 0 and {maxWounds} (the current W: baseCharacteristics.W, plus Hardy, plus advances.W).",
                "state.wounds"));
        }

        if (TryGetInt(root, "state", "fortune", out var fortune) && TryGetInt(root, "state", "fate", out var fate)
            && fortune > fate)
        {
            errors.Add(new ErrorEnvelope("fortune_exceeds_fate",
                "state.fortune cannot exceed state.fate.", "state.fortune"));
        }

        if (TryGetInt(root, "xp", "spent", out var spent) && TryGetInt(root, "xp", "total", out var total)
            && spent > total)
        {
            errors.Add(new ErrorEnvelope("xp_overspent", "xp.spent cannot exceed xp.total.", "xp.spent"));
        }

        // Story 15: freeAdvance, when present, must name a characteristic that actually has an
        // advances entry -- it records which advance the free one went to, never a second advance.
        if (root.TryGetProperty("freeAdvance", out var freeAdvance) && freeAdvance.ValueKind == JsonValueKind.String)
        {
            var key = freeAdvance.GetString()!;
            var namesAnAdvance = root.TryGetProperty("advances", out var advancesForFree)
                && advancesForFree.ValueKind == JsonValueKind.Object
                && advancesForFree.TryGetProperty(key, out _);

            if (!namesAnAdvance)
            {
                errors.Add(new ErrorEnvelope("free_advance_not_in_advances",
                    $"freeAdvance names {key}, which has no matching entry in advances.", "freeAdvance"));
            }
        }

        // Story 15: careerHistory[].advancesTaken is provenance only, never a legality input
        // (rules-engine.md §3) -- but the provenance itself must not outrun the running total.
        if (root.TryGetProperty("careerHistory", out var careerHistory) && careerHistory.ValueKind == JsonValueKind.Array)
        {
            var takenSums = new Dictionary<string, int>();
            foreach (var entry in careerHistory.EnumerateArray())
            {
                if (entry.ValueKind != JsonValueKind.Object
                    || !entry.TryGetProperty("advancesTaken", out var taken)
                    || taken.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                foreach (var prop in taken.EnumerateObject())
                {
                    if (prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetInt32(out var value))
                    {
                        takenSums[prop.Name] = takenSums.GetValueOrDefault(prop.Name) + value;
                    }
                }
            }

            foreach (var (key, sum) in takenSums)
            {
                var advanceTotal = GetInt(root, "advances", key);
                if (sum > advanceTotal)
                {
                    errors.Add(new ErrorEnvelope("career_history_exceeds_advances",
                        $"careerHistory advancesTaken for {key} sums to {sum}, which exceeds advances.{key} ({advanceTotal}).",
                        $"advances.{key}"));
                }
            }
        }

        // Story 15: an advance can only sit on top of a characteristic the character possesses --
        // a null baseCharacteristics[k] means "does not possess", so advances[k] must not exist.
        if (root.TryGetProperty("advances", out var advancesForBase) && advancesForBase.ValueKind == JsonValueKind.Object)
        {
            foreach (var prop in advancesForBase.EnumerateObject())
            {
                var hasBaseCharacteristic = root.TryGetProperty("baseCharacteristics", out var baseCharacteristics)
                    && baseCharacteristics.ValueKind == JsonValueKind.Object
                    && baseCharacteristics.TryGetProperty(prop.Name, out var baseValue)
                    && baseValue.ValueKind == JsonValueKind.Number;

                if (!hasBaseCharacteristic)
                {
                    errors.Add(new ErrorEnvelope("advance_without_base_characteristic",
                        $"advances.{prop.Name} is set, but baseCharacteristics.{prop.Name} is null or absent.",
                        $"advances.{prop.Name}"));
                }
            }
        }

        return errors;
    }

    /// <summary>0 when the object, property, or value is absent/non-numeric — a sparse `advances`
    /// map omits a key to mean "no advance", and a null characteristic contributes nothing to a sum.</summary>
    private static int GetInt(JsonElement root, string objectName, string property) =>
        TryGetInt(root, objectName, property, out var value) ? value : 0;

    private static bool TryGetInt(JsonElement root, string objectName, string property, out int value)
    {
        value = 0;
        return root.TryGetProperty(objectName, out var obj)
            && obj.ValueKind == JsonValueKind.Object
            && obj.TryGetProperty(property, out var prop)
            && prop.ValueKind is JsonValueKind.Number
            && prop.TryGetInt32(out value);
    }
}
