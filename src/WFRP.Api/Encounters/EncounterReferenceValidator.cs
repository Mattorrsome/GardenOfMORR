using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Encounters;

/// <summary>
/// AD-11: every reference a combatant carries resolves at the write boundary. A character must exist and be
/// owned by the caller (<c>CharacterDocument</c> has no <c>IsPublic</c> yet, so "owned or public" is "owned";
/// when it lands this one predicate widens). A stat block slug must resolve with <c>IgnoreQueryFilters()</c>:
/// a reference keeps working when its book is toggled off (§2.6).
/// Only refs <paramref name="alreadyHeld"/> does not contain are checked, so editing a slot whose referent
/// was later deleted still saves (a dangling reference is a state, not an error).
/// </summary>
public static class EncounterReferenceValidator
{
    public static async Task<ErrorEnvelope?> ValidateAsync(
        AppDbContext appDb, RulesDbContext rulesDb, Guid userId, JsonElement root, ISet<string> alreadyHeld, CancellationToken ct)
    {
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("combatants", out var combatants)
            || combatants.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        var i = 0;
        foreach (var combatant in combatants.EnumerateArray())
        {
            if (combatant.TryGetProperty("ref", out var reference))
            {
                var key = Key(reference);
                if (key is not null && !alreadyHeld.Contains(key))
                {
                    var miss = await ExistsAsync(appDb, rulesDb, userId, reference, ct);
                    if (miss is not null)
                    {
                        return new ErrorEnvelope("unresolved_reference", miss, $"combatants[{i}].ref");
                    }
                }
            }

            i++;
        }

        return null;
    }

    /// <summary>Stable identity of a ref, for the "already in the stored document" comparison. A <c>manual</c>
    /// ref has no key: it references nothing, so there is nothing to resolve.</summary>
    public static string? Key(JsonElement reference)
    {
        if (reference.ValueKind != JsonValueKind.Object || !reference.TryGetProperty("type", out var type))
        {
            return null;
        }

        return type.GetString() switch
        {
            "character" when reference.TryGetProperty("id", out var id) => $"character:{id.GetString()}",
            "statblock" when reference.TryGetProperty("slug", out var slug) => $"statblock:{slug.GetString()}",
            _ => null,
        };
    }

    public static async Task<string?> ExistsAsync(
        AppDbContext appDb, RulesDbContext rulesDb, Guid userId, JsonElement reference, CancellationToken ct)
    {
        switch (reference.GetProperty("type").GetString())
        {
            case "character":
            {
                var raw = reference.GetProperty("id").GetString();
                var found = Guid.TryParse(raw, out var id)
                    && await appDb.Characters.AsNoTracking().AnyAsync(c => c.Id == id && c.OwnerId == userId, ct);
                return found ? null : $"'{raw}' does not resolve to one of your characters.";
            }

            default:
            {
                var slug = reference.GetProperty("slug").GetString();
                var found = await rulesDb.StatBlocks.IgnoreQueryFilters().AnyAsync(s => s.Slug == slug, ct);
                return found ? null : $"'{slug}' does not resolve to a stat block.";
            }
        }
    }
}
