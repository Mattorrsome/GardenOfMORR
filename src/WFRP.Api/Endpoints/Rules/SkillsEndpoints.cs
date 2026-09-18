using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class SkillsEndpoints
{
    public static void MapSkillsEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/skills", async (string? type, RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var query = db.Skills.Include(s => s.SourceBook).AsQueryable();
            if (!string.IsNullOrWhiteSpace(type))
            {
                query = query.Where(s => s.Type == type);
            }

            var rows = await query.OrderBy(s => s.Name).ThenBy(s => s.Slug).ToListAsync(ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });
}
