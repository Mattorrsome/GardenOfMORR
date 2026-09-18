using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class TablesEndpoints
{
    /// <summary>
    /// A lookup, not a roll — <c>POST /api/roll</c> is story 26. The code is book-namespaced
    /// (`WFRPCore:2-5`); a bare number is never a key.
    /// </summary>
    public static void MapTablesEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/tables/{code}", async Task<Results<Ok<RandomTableDto>, NotFound<ErrorEnvelope>>>
            (string code, RulesDbContext db, CancellationToken ct) =>
        {
            NotFound<ErrorEnvelope> NotFound(string why) => TypedResults.NotFound(
                new ErrorEnvelope("table_not_found", $"No random table '{code}': {why}", "code"));

            var halves = code.Split(':', 2);
            if (halves.Length != 2 || halves[0].Length == 0 || halves[1].Length == 0)
            {
                return NotFound("a table code is book-namespaced, as in 'WFRPCore:2-5'.");
            }

            var book = await db.SourceBooks.FirstOrDefaultAsync(
                b => b.Code.ToUpper() == halves[0].ToUpper(), ct);
            if (book is null)
            {
                return NotFound($"no source book with code '{halves[0]}'.");
            }

            var canonicalCode = $"{book.Code}:{halves[1]}";
            var table = await db.RandomTables
                .Include(t => t.SourceBook)
                .Include(t => t.Successor)
                .Include(t => t.Entries)
                .FirstOrDefaultAsync(t => t.Code == canonicalCode, ct);

            if (table is null)
            {
                return NotFound($"'{halves[0]}' has no table '{halves[1]}'.");
            }

            // The successor can live in a book the active filter excludes — a substitution must
            // stay visible even then, the same cross-book seam RulesQuery.ResolveAsync closes.
            if (table.SupersededBy is not null && table.Successor is null)
            {
                table.Successor = await db.RandomTables.IgnoreQueryFilters()
                    .FirstOrDefaultAsync(t => t.Id == table.SupersededBy, ct);
            }

            return TypedResults.Ok(table.ToDto());
        });
}
