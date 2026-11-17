using System.Text.Json.Nodes;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Rules.Derived;

namespace WFRP.Api.Characters;

/// <summary>
/// The one reader of a saved character's current profile (AD-13: <see cref="StartingProfile"/> and
/// <see cref="Characteristics"/> calculate, this only reads the document): Starting = the rolled
/// <c>baseCharacteristics</c> plus the Starting Profile bonuses of the talents held (2026-11-17),
/// Current = Starting + <c>advances</c>. Used by the stat block (and so combat, print and every
/// export), the insanity tests and the wounds invariant. Reads defensively: the invariant runs before
/// the schema, so a malformed value counts as absent rather than throwing.
/// </summary>
public static class CharacterProfile
{
    private static readonly string[] Keys = ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel", "A", "W", "M", "Mag", "IP", "FP"];

    public static IReadOnlyDictionary<string, int?> Current(JsonObject document, IReadOnlyDictionary<string, IReadOnlyList<ProfileBonus>> bonuses)
    {
        var baseValues = document["baseCharacteristics"] as JsonObject;
        var advances = document["advances"] as JsonObject;
        var rolled = Keys.ToDictionary(k => k, k => Int(baseValues?[k]));
        var starting = StartingProfile.Apply(rolled, StartingProfile.BonusesFor(HeldTalents(document), bonuses).Select(b => b.Bonus));
        return starting.ToDictionary(
            p => p.Key,
            p => p.Value is int value ? Characteristics.CurrentCharacteristic(value, Int(advances?[p.Key]) ?? 0) : (int?)null);
    }

    /// <summary><see cref="Current"/>, loading the held talents' bonuses first.</summary>
    public static async Task<IReadOnlyDictionary<string, int?>> CurrentAsync(RulesDbContext db, JsonObject document, CancellationToken ct) =>
        Current(document, await SavedCharacterResolver.ProfileBonusesAsync(db, HeldTalents(document).Select(t => t.Slug), ct));

    public static IEnumerable<HeldTalent> HeldTalents(JsonObject document) =>
        (document["talents"] as JsonArray ?? [])
            .OfType<JsonObject>()
            .Select(t => new HeldTalent(Str(t["talentSlug"]) ?? "", Str(t["source"])))
            .Where(t => t.Slug.Length > 0);

    /// <summary>Talent rows (with <c>ProfileBonuses</c> loaded) as the <see cref="StartingProfile"/> catalogue.</summary>
    public static IReadOnlyDictionary<string, IReadOnlyList<ProfileBonus>> Catalog(IEnumerable<Talent> talents) =>
        talents.Where(t => t.ProfileBonuses.Count > 0).ToDictionary(
            t => t.Slug,
            t => (IReadOnlyList<ProfileBonus>)[.. t.ProfileBonuses.Select(b => new ProfileBonus(b.Characteristic, b.Bonus))],
            StringComparer.Ordinal);

    private static int? Int(JsonNode? node) => node is JsonValue v && v.TryGetValue<int>(out var i) ? i : null;

    private static string? Str(JsonNode? node) => node is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}
