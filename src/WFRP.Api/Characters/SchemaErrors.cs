using Json.Schema;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Characters;

/// <summary>
/// Shared by <see cref="CharacterSchemaValidator"/> and the encounter validator. Evaluation returns
/// one tree of pass/fail nodes, not one error -- a failing nested `$ref` also fails every ancestor
/// `properties`/`allOf` wrapping it. The deepest failing node (most path segments) is the one that
/// actually names what is wrong; the shallow ones are rollups.
/// </summary>
public static class SchemaErrors
{
    private static readonly Lazy<string> SchemaDirectory = new(() =>
    {
        var dir = Path.Combine(AppContext.BaseDirectory, "data", "schema");
        SchemaRegistry.Global.Register(JsonSchema.FromText(File.ReadAllText(Path.Combine(dir, "common.schema.json"))));
        return dir;
    });

    /// <summary>Loads a schema file from the copied <c>data/schema</c> output; <c>common.schema.json</c> is
    /// registered exactly once for every document schema's cross-file `$ref`s.</summary>
    public static JsonSchema Load(string fileName) =>
        JsonSchema.FromText(File.ReadAllText(Path.Combine(SchemaDirectory.Value, fileName)));

    public static ErrorEnvelope Pick(EvaluationResults root, string schemaFile)
    {
        var candidates = new List<EvaluationResults>();
        Collect(root, candidates);

        var best = candidates
            .OrderByDescending(c => c.InstanceLocation.ToString().Count(ch => ch == '/'))
            .FirstOrDefault();

        if (best is null)
        {
            return new ErrorEnvelope("schema_validation_failed", $"The document does not match {schemaFile}.", null);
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
