using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class BooksEndpoints
{
    /// <summary>
    /// The picker's own source, and the one rules list the book filter does not narrow —
    /// <c>SourceBook</c> carries no <c>SourceBookId</c>, and a book selector that hid the books
    /// you had not selected could never be used to select one.
    /// </summary>
    public static void MapBooksEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/books", async (RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var rows = await db.SourceBooks.OrderBy(b => b.Code).ToListAsync(ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToDto).ToList().AsList(books));
        });
}
