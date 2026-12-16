using System.Text.Json;
using Json.Schema;
using WFRP.Api.Characters;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Encounters;

/// <summary>
/// Server-authoritative contract enforcement (AD-6) for the encounter document against
/// <c>encounter.v3.schema.json</c>. The encounter and character version counters never couple.
/// </summary>
public static class EncounterSchemaValidator
{
    public const int CurrentVersion = 3;

    private static readonly Lazy<JsonSchema> V3Schema = new(() => SchemaErrors.Load("encounter.v3.schema.json"));

    /// <summary>Returns the most specific violation, or null when the document is valid.</summary>
    public static ErrorEnvelope? Validate(JsonElement document)
    {
        var results = V3Schema.Value.Evaluate(document, new EvaluationOptions { OutputFormat = OutputFormat.Hierarchical });
        return results.IsValid ? null : SchemaErrors.Pick(results, "encounter.v3.schema.json");
    }
}
