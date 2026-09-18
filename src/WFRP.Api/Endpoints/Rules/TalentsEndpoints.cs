using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class TalentsEndpoints
{
    public static void MapTalentsEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/talents", async (RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var rows = await db.Talents.Include(t => t.SourceBook)
                .OrderBy(t => t.Name).ThenBy(t => t.Slug).ToListAsync(ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });
}
