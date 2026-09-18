using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class EquipmentEndpoints
{
    public static void MapEquipmentEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/weapons", async (RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            // Qualities come back with their descriptions, and resolve even when the quality is
            // printed in a different book than the weapon (four such links in the corpus today).
            var rows = await RulesQuery.ResolveAsync(
                db.Weapons.OrderBy(w => w.Name).ThenBy(w => w.Slug),
                db.Weapons.IgnoreQueryFilters()
                    .Include(w => w.SourceBook)
                    .Include(w => w.QualityLinks).ThenInclude(l => l.Quality).ThenInclude(q => q.SourceBook),
                ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });

        app.MapGet("/armour", async (RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var rows = await db.Armour.Include(a => a.SourceBook)
                .OrderBy(a => a.Name).ThenBy(a => a.Slug).ToListAsync(ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });

        app.MapGet("/trappings", async (RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var rows = await db.Trappings.Include(t => t.SourceBook)
                .OrderBy(t => t.Name).ThenBy(t => t.Slug).ToListAsync(ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });
    }
}
