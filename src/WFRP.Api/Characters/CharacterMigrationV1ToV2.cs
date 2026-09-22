using System.Text.Json.Nodes;

namespace WFRP.Api.Characters;

/// <summary>
/// The one migration step this story adds: v1 → v2 (Shallya's Mercy's `shallyaMercyUsed`).
/// Registered once at startup via <c>CharacterMigrations.Register(1, Transform)</c>
/// (<c>Program.cs</c>) -- <see cref="CharacterMigrations"/> stays the generic chain runner and
/// knows nothing about any one version's shape.
/// </summary>
public static class CharacterMigrationV1ToV2
{
    /// <summary>A v1 document never had Shallya's Mercy bookkeeping to begin with, so `false`
    /// (never used yet) is the only honest default -- never inferred from anything else on the
    /// document.</summary>
    public static JsonNode Transform(JsonNode document)
    {
        var obj = document.AsObject();
        obj["schemaVersion"] = 2;
        obj["shallyaMercyUsed"] = false;
        return obj;
    }
}
