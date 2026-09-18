using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class LoresEndpoints
{
    public static void MapLoresEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/lores", async (bool? includeNpcOnly, RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            // Dark Lores, the Lore of Nagash and the Lore of Spirits are excluded by default; the
            // NPC maker sets includeNpcOnly=true. The character builder never offers them.
            var roots = db.Lores.AsQueryable();
            if (includeNpcOnly != true)
            {
                roots = roots.Where(l => !l.IsNpcOnly);
            }

            var rows = await RulesQuery.ResolveAsync(
                roots.OrderBy(l => l.Name).ThenBy(l => l.Slug),
                db.Lores.IgnoreQueryFilters().Include(l => l.SourceBook).Include(l => l.LoreSkill),
                ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });
}
