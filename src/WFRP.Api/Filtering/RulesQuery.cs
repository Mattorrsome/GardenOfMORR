using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules.Entities;

namespace WFRP.Api.Filtering;

public static class RulesQuery
{
    /// <summary>
    /// Selects which rows are returned **through** the book filter, then re-reads exactly those
    /// rows with every embedded reference resolved.
    ///
    /// The filter decides what is listed; it must never gut what a listed row embeds. The corpus
    /// is full of cross-book references — 489 stat-block skills, 415 talents and 168 weapons point
    /// at rows from a different book than the stat block itself — so resolving enrichment
    /// *through* the filter would return Bandits with half their skills missing under
    /// `?books=OWB`. This is the same <c>IgnoreQueryFilters()</c> seam story 14's saved-character
    /// resolver uses, in one place rather than one per endpoint (AD-10).
    /// </summary>
    /// <param name="roots">The filtered query deciding which rows are in the answer, ordered.</param>
    /// <param name="graph">The same set with <c>IgnoreQueryFilters()</c> and every needed Include.</param>
    public static async Task<List<T>> ResolveAsync<T>(
        IQueryable<T> roots, IQueryable<T> graph, CancellationToken ct) where T : class, IBookScoped
    {
        var ids = await roots.Select(x => x.Id).ToListAsync(ct);
        if (ids.Count == 0)
        {
            return [];
        }

        var rows = (await graph.Where(x => ids.Contains(x.Id)).ToListAsync(ct)).ToDictionary(x => x.Id);
        return [.. ids.Select(id => rows[id])];
    }
}
