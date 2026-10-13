using System.Text.Json;
using Json.Schema;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Characters;

/// <summary>
/// Server-authoritative contract enforcement (AD-6): the writer validates a document against
/// <c>character.v2.schema.json</c> before persisting, independent of whatever the client's Zod
/// check already did. Story 17 (Shallya's Mercy's one-time-use field) added v2 -- new/saved
/// documents always target it; a v1 document only survives as an already-persisted row, migrated
/// up (<see cref="CharacterMigrations"/>) and re-validated against this same v2 schema on read
/// (<c>CharacterEndpoints.TryReadDocument</c>, story 29b), so an unknown/missing/stale <c>schemaVersion</c> is
/// refused by the schema's own `const: 2`, never silently accepted. <c>character.v1/v2.schema.json</c>
/// and <c>common.schema.json</c> are copied to the output directory (see the .csproj) and loaded
/// from there; <c>common.schema.json</c> is registered once in the global schema registry so both
/// versions' cross-file `$ref`s resolve.
/// </summary>
public static class CharacterSchemaValidator
{
    /// <summary>The schema version every new write targets, and every read is migrated up to.</summary>
    public const int CurrentVersion = 2;

    private static readonly Lazy<JsonSchema> V2Schema = new(LoadV2Schema);

    /// <summary>Returns the most specific violation, or null when the document is valid.</summary>
    public static ErrorEnvelope? Validate(JsonElement document)
    {
        var results = V2Schema.Value.Evaluate(document, new EvaluationOptions { OutputFormat = OutputFormat.Hierarchical });
        return results.IsValid ? null : SchemaErrors.Pick(results, "character.v2.schema.json");
    }

    private static JsonSchema LoadV2Schema() => SchemaErrors.Load("character.v2.schema.json");
}
