using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Settings;

public record BookSettingDto(string Code, string Title, string? Description, bool Enabled);

public record InitiativeSettingDto(bool PlayersRollInitiative);

public record BookPreferenceInput(string? Code, bool Enabled);

public record UpdateBookSettingsRequest(IReadOnlyList<BookPreferenceInput>? Books);

/// <summary>
/// The HTTP surface <see cref="UserBookPreference"/>'s own doc comment says is missing:
/// <c>IBookFilter</c>'s fallback chain (`?books=` -> preferences -> all) has had no way for a real
/// user to drive its middle tier until this. Outside the anonymous, output-cached `/api` rules
/// group and behind <c>RequireAuthorization()</c> — there is no such thing as an anonymous
/// caller's book preference, so unlike the rules group nothing here is ever served to a guest.
/// </summary>
public static class SettingsEndpoints
{
    public static void MapSettingsEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/settings").RequireAuthorization();

        group.MapGet("/books", async (RulesDbContext rulesDb, AppDbContext appDb, HttpContext ctx, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return Results.Unauthorized();
            }

            var books = await rulesDb.SourceBooks.OrderBy(b => b.Code).ToListAsync(ct);
            var prefs = await appDb.UserBookPreferences.Where(p => p.UserId == userId).ToListAsync(ct);

            // Mirrors BookFilter.ResolveAsync exactly (Filtering/BookFilter.cs): no preference row
            // at all yet -> every book defaults enabled (the "all books" fallback tier). Once the
            // caller has ANY row, a book with no row of its own is excluded, not defaulted true —
            // this screen must never claim a book is active when the rules endpoints would
            // actually filter it out.
            HashSet<string>? enabledCodes = prefs.Count == 0
                ? null
                : prefs.Where(p => p.Enabled).Select(p => p.SourceBookCode).ToHashSet(StringComparer.OrdinalIgnoreCase);

            return Results.Ok(books
                .Select(b => new BookSettingDto(b.Code, b.Title, b.Description, enabledCodes?.Contains(b.Code) ?? true))
                .ToList());
        });

        group.MapPut("/books", async (UpdateBookSettingsRequest? req, HttpContext ctx,
            AppDbContext appDb, SourceBookCatalog catalog, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return Results.Unauthorized();
            }

            if (req?.Books is null)
            {
                return Results.BadRequest(new ErrorEnvelope(
                    "books_required", "A books array is required.", "books"));
            }

            // A null/blank code, or one the catalog doesn't recognise (typo, renamed book), is
            // dropped rather than persisted as a dead row a real book code could later collide
            // with. Grouping by code and taking the last entry means two items naming the same
            // book in one request can never both hit the insert branch below and violate the
            // (UserId, SourceBookCode) unique index — last one in the request wins.
            var incoming = req.Books
                .Where(b => !string.IsNullOrWhiteSpace(b.Code) && catalog.IdFor(b.Code) is not null)
                .GroupBy(b => b.Code!, StringComparer.OrdinalIgnoreCase)
                .Select(g => g.Last());

            var existing = await appDb.UserBookPreferences
                .Where(p => p.UserId == userId)
                .ToDictionaryAsync(p => p.SourceBookCode, ct);

            foreach (var item in incoming)
            {
                if (existing.TryGetValue(item.Code!, out var row))
                {
                    row.Enabled = item.Enabled;
                }
                else
                {
                    appDb.UserBookPreferences.Add(new UserBookPreference
                    {
                        Id = Guid.NewGuid(),
                        UserId = userId,
                        SourceBookCode = item.Code!,
                        Enabled = item.Enabled
                    });
                }
            }

            await appDb.SaveChangesAsync(ct);
            return Results.NoContent();
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapGet("/initiative", async (HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return Results.Unauthorized();
            }

            var value = await appDb.AppUsers.Where(u => u.Id == userId)
                .Select(u => u.PlayersRollInitiative).SingleOrDefaultAsync(ct);
            return Results.Ok(new InitiativeSettingDto(value));
        });

        group.MapPut("/initiative", async (InitiativeSettingDto req, HttpContext ctx,
            AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return Results.Unauthorized();
            }

            var updated = await appDb.AppUsers.Where(u => u.Id == userId)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.PlayersRollInitiative, req.PlayersRollInitiative), ct);
            return updated == 0 ? Results.Unauthorized() : Results.NoContent();
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();
    }

    private static bool TryGetUserId(HttpContext ctx, out Guid userId) =>
        Guid.TryParse(ctx.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out userId);
}
