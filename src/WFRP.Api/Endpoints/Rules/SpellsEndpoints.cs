using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class SpellsEndpoints
{
    public static void MapSpellsEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/spells", async (string? lore, RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var roots = db.Spells.AsQueryable();
            if (!string.IsNullOrWhiteSpace(lore))
            {
                roots = roots.Where(s => s.Lore.Slug == lore);
            }

            var rows = await RulesQuery.ResolveAsync(
                roots.OrderBy(s => s.Name).ThenBy(s => s.Slug),
                db.Spells.IgnoreQueryFilters().Include(s => s.SourceBook).Include(s => s.Lore),
                ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });
}
