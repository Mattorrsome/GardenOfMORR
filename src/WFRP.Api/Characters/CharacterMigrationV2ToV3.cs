using System.Text.Json.Nodes;

namespace WFRP.Api.Characters;

/// <summary>v2 → v3 (2026-11-06 NPC creature careers): `statBlockSlug`, the bestiary entry an NPC
/// was seeded from. Registered via <c>CharacterMigrations.Register(2, Transform)</c> (<c>Program.cs</c>).</summary>
public static class CharacterMigrationV2ToV3
{
    /// <summary>No v2 document recorded a bestiary entry, so null is the only honest default.</summary>
    public static JsonNode Transform(JsonNode document)
    {
        var obj = document.AsObject();
        obj["schemaVersion"] = 3;
        obj["statBlockSlug"] = null;
        return obj;
    }
}
