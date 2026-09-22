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
/// (<c>CharacterEndpoints.Project</c>), so an unknown/missing/stale <c>schemaVersion</c> is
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
        return results.IsValid ? null : PickError(results);
    }

    private static JsonSchema LoadV2Schema()
    {
        var schemaDir = Path.Combine(AppContext.BaseDirectory, "data", "schema");
        var common = JsonSchema.FromText(File.ReadAllText(Path.Combine(schemaDir, "common.schema.json")));
        SchemaRegistry.Global.Register(common);

        return JsonSchema.FromText(File.ReadAllText(Path.Combine(schemaDir, "character.v2.schema.json")));
    }

    /// <summary>
    /// Evaluation returns one tree of pass/fail nodes, not one error — a failing nested `$ref` also
    /// fails every ancestor `properties`/`allOf` wrapping it. The deepest failing node (most path
    /// segments) is the one that actually names what is wrong; the shallow ones are rollups.
    /// </summary>
    private static ErrorEnvelope PickError(EvaluationResults root)
    {
        var candidates = new List<EvaluationResults>();
        Collect(root, candidates);

        var best = candidates
            .OrderByDescending(c => c.InstanceLocation.ToString().Count(ch => ch == '/'))
            .FirstOrDefault();

        if (best is null)
        {
            return new ErrorEnvelope("schema_validation_failed", "The document does not match character.v2.schema.json.", null);
        }

        var pointer = best.InstanceLocation.ToString().Trim('/');
        var field = string.IsNullOrEmpty(pointer) ? null : pointer.Replace('/', '.');
        return new ErrorEnvelope("schema_validation_failed", best.Errors!.Values.First(), field);
    }

    private static void Collect(EvaluationResults node, List<EvaluationResults> into)
    {
        // A valid node's failing children are noise, not signal: e.g. `anySlug` is `anyOf` [slug,
        // qualifiedSlug], and a bare slug legitimately fails the `qualifiedSlug` branch while the
        // `anyOf` itself passes. Stop descending the moment a node is valid, or that non-match
        // outranks the real failure elsewhere by sitting deeper in the instance.
        if (node.IsValid)
        {
            return;
        }

        if (node.Errors is { Count: > 0 })
        {
            into.Add(node);
        }

        if (node.Details is not null)
        {
            foreach (var child in node.Details)
            {
                Collect(child, into);
            }
        }
    }
}
