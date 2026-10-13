using System.Collections.Concurrent;
using System.Text.Json.Nodes;

namespace WFRP.Api.Characters;

/// <summary>
/// The migration chain's registration point (§2.3, AD-6): a character migrates on read via a pure
/// `v(n) -> v(n+1)` function and is rewritten on next save — no in-place database migration of
/// jsonb. `character.v1.schema.json` IS the v1 shape and has no predecessor, so nothing is
/// registered yet; a future `character.v2.schema.json` costs one call to <see cref="Register"/>,
/// not a redesign of this type.
/// </summary>
public static class CharacterMigrations
{
    private static readonly ConcurrentDictionary<int, Func<JsonNode, JsonNode>> Steps = new();

    /// <summary>Registers the pure transform that upgrades a document from <paramref name="fromVersion"/> to <paramref name="fromVersion"/> + 1.</summary>
    public static void Register(int fromVersion, Func<JsonNode, JsonNode> transform) => Steps[fromVersion] = transform;

    /// <summary>Applies every registered step in order until the document reaches <paramref name="targetVersion"/>.</summary>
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
