using System.Collections.Concurrent;
using System.Text.Json.Nodes;

namespace WFRP.Api.Encounters;

/// <summary>
/// The encounter migration chain (§2.3, AD-6): a pure `v(n) -> v(n+1)` applied on read, rewritten on next
/// save. `encounter.v1.schema.json` IS the v1 shape and has no predecessor, so nothing is registered.
/// There is no discard path: a missing step throws and the read path surfaces <c>encounter_migration_failed</c>.
/// </summary>
public static class EncounterMigrations
{
    private static readonly ConcurrentDictionary<int, Func<JsonNode, JsonNode>> Steps = new();

    public static void Register(int fromVersion, Func<JsonNode, JsonNode> transform) => Steps[fromVersion] = transform;

    /// <summary>Forgets a registered step (the chain tests prove a missing step refuses).</summary>
    public static void Unregister(int fromVersion) => Steps.TryRemove(fromVersion, out _);

    public static JsonNode Migrate(JsonNode document, int fromVersion, int targetVersion)
    {
        if (fromVersion > targetVersion)
        {
            throw new InvalidOperationException(
                $"Cannot migrate schemaVersion {fromVersion} down to {targetVersion} -- the chain only runs forward.");
        }

        var current = document;
        for (var version = fromVersion; version < targetVersion; version++)
        {
            if (!Steps.TryGetValue(version, out var step))
            {
                throw new InvalidOperationException(
                    $"No migration registered from schemaVersion {version} — cannot reach {targetVersion}.");
            }

            current = step(current);
        }

        return current;
    }
}
