namespace WFRP.Rules.Advancement;

/// <summary>Shortest routes over the career exit graph (CAP-12).</summary>
public static class CareerPaths
{
    /// <summary>
    /// Fewest-exits route from <paramref name="from"/> to <paramref name="to"/>, both endpoints
    /// included, or <c>null</c> when none exists. BFS expanding neighbours in ordinal slug order and
    /// keeping the first parent found, so among tied shortest routes the same one is always
    /// returned regardless of edge order. <c>from == to</c> is the one-element path.
    /// </summary>
    public static IReadOnlyList<string>? ShortestPath(
        IEnumerable<(string From, string To)> edges, string from, string to)
    {
        if (from == to)
        {
            return [from];
        }

        var exits = edges
            .GroupBy(e => e.From, StringComparer.Ordinal)
            .ToDictionary(
                g => g.Key,
                g => g.Select(e => e.To).Order(StringComparer.Ordinal).ToList(),
                StringComparer.Ordinal);

        var parent = new Dictionary<string, string>(StringComparer.Ordinal) { [from] = from };
        var queue = new Queue<string>([from]);
        while (queue.TryDequeue(out var node))
        {
            foreach (var next in exits.GetValueOrDefault(node) ?? [])
            {
                if (!parent.TryAdd(next, node))
                {
                    continue;
                }

                if (next == to)
                {
                    var path = new List<string> { to };
                    for (var at = to; at != from; at = parent[at])
                    {
                        path.Add(parent[at]);
                    }

                    path.Reverse();
                    return path;
                }

                queue.Enqueue(next);
            }
        }

        return null;
    }
}
