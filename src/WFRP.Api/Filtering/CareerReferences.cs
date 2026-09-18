using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;

namespace WFRP.Api.Filtering;

public static class CareerReferences
{
    /// <summary>
    /// <c>StatBlock.CareerSlug</c> is a polymorphic pointer: it may name a <c>Career</c> or a
    /// <c>CreatureCareer</c> row and carries no FK. Career is tried first, then creature career,
    /// and an unresolvable slug yields no entry — the client is never handed a bare string it
    /// would have to guess the type of.
    ///
    /// Resolved with <c>IgnoreQueryFilters()</c>: this is the reference a returned stat block
    /// already embeds, not a row being offered for selection.
    /// </summary>
    public static async Task<Dictionary<string, CareerRef>> ResolveAsync(
        RulesDbContext db, IEnumerable<string?> slugs, CancellationToken ct = default)
    {
        var wanted = slugs.OfType<string>().Distinct().ToList();
        var resolved = new Dictionary<string, CareerRef>(StringComparer.Ordinal);
        if (wanted.Count == 0)
        {
            return resolved;
        }

        foreach (var slug in await db.Careers.IgnoreQueryFilters()
                     .Where(c => wanted.Contains(c.Slug)).Select(c => c.Slug).ToListAsync(ct))
        {
            resolved[slug] = new CareerRef(slug, CareerRef.Career);
        }

        foreach (var slug in await db.CreatureCareers.IgnoreQueryFilters()
                     .Where(c => wanted.Contains(c.Slug)).Select(c => c.Slug).ToListAsync(ct))
        {
            resolved.TryAdd(slug, new CareerRef(slug, CareerRef.CreatureCareer));
        }

        return resolved;
    }

    public static CareerRef? For(this IReadOnlyDictionary<string, CareerRef> resolved, string? slug) =>
        slug is not null && resolved.TryGetValue(slug, out var career) ? career : null;
}
