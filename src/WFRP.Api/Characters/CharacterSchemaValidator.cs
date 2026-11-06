using System.Text.Json;
using Json.Schema;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Characters;

/// <summary>
/// Server-authoritative contract enforcement (AD-6): the writer validates a document against
/// <c>character.v3.schema.json</c> before persisting, independent of whatever the client's Zod
/// check already did. Story 17 (Shallya's Mercy's one-time-use field) added v2 -- new/saved
/// documents targeted it until v3 (2026-11-06, `statBlockSlug`); an older document only survives as an already-persisted row, migrated
/// up (<see cref="CharacterMigrations"/>) and re-validated against the current schema on read
/// (<c>CharacterEndpoints.TryReadDocument</c>, story 29b), so an unknown/missing/stale <c>schemaVersion</c> is
/// refused by the schema's own `const`, never silently accepted. <c>character.v1/v2/v3.schema.json</c>
/// and <c>common.schema.json</c> are copied to the output directory (see the .csproj) and loaded
/// from there; <c>common.schema.json</c> is registered once in the global schema registry so both
/// versions' cross-file `$ref`s resolve.
/// </summary>
public static class CharacterSchemaValidator
{
    /// <summary>The schema version every new write targets, and every read is migrated up to.</summary>
    public const int CurrentVersion = 3;

    private static readonly Lazy<JsonSchema> Schema = new(() => SchemaErrors.Load(SchemaFile));

    private const string SchemaFile = "character.v3.schema.json";

    /// <summary>Returns the most specific violation, or null when the document is valid.</summary>
    public static ErrorEnvelope? Validate(JsonElement document)
    {
        var results = Schema.Value.Evaluate(document, new EvaluationOptions { OutputFormat = OutputFormat.Hierarchical });
        return results.IsValid ? null : SchemaErrors.Pick(results, SchemaFile);
    }
}
