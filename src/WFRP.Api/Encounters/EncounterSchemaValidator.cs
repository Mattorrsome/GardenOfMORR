using System.Text.Json;
using Json.Schema;
using WFRP.Api.Characters;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Encounters;

/// <summary>
/// Server-authoritative contract enforcement (AD-6) for the encounter document against
/// <c>encounter.v1.schema.json</c>. The encounter and character version counters never couple.
/// </summary>
public static class EncounterSchemaValidator
{
    public const int CurrentVersion = 1;

    private static readonly Lazy<JsonSchema> V1Schema = new(() => SchemaErrors.Load("encounter.v1.schema.json"));

    /// <summary>Returns the most specific violation, or null when the document is valid.</summary>
    public static ErrorEnvelope? Validate(JsonElement document)
    {
        var results = V1Schema.Value.Evaluate(document, new EvaluationOptions { OutputFormat = OutputFormat.Hierarchical });
        return results.IsValid ? null : SchemaErrors.Pick(results, "encounter.v1.schema.json");
    }
}
