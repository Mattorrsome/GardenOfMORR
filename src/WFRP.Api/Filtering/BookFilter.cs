using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;

namespace WFRP.Api.Filtering;

/// <summary>
/// Resolves, in order: `?books=` if present → the caller's <see cref="UserBookPreference"/> rows if
/// authenticated → all books (`data-model.md` §2.6).
///
/// **Absent and empty are different.** `?books=` omitted runs the fallback chain; `?books=` present
/// and empty is an explicit empty set and is honoured as written. Falling through to "all" on an
/// empty value would make a content-gating filter fail *open* while looking like success.
/// </summary>
public sealed class BookFilter(SourceBookCatalog catalog, AppDbContext app) : IBookFilter
{
    public bool IsUnrestricted { get; private set; } = true;
    public IReadOnlyList<int> BookIds { get; private set; } = [];
    public IReadOnlyList<string> BookCodes { get; private set; } = [];
    public bool ExplicitlyEmpty { get; private set; }
    public string CacheKey { get; private set; } = "all";

    public async Task ResolveAsync(HttpContext http)
    {
        if (http.Request.Query.TryGetValue("books", out var raw))
        {
            var codes = raw.ToString()
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            Select(codes, explicitlyEmpty: codes.Length == 0);
            return;
        }

        if (Guid.TryParse(http.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var userId))
        {
            var prefs = await app.UserBookPreferences
                .Where(p => p.UserId == userId)
                .ToListAsync(http.RequestAborted);

            if (prefs.Count > 0)
            {
                var enabled = prefs.Where(p => p.Enabled).Select(p => p.SourceBookCode).ToList();
                // Every preference disabled is the user's own "no books selected" — the same
                // explicit-empty signal `?books=` gives, not indistinguishable "no results".
                Select(enabled, explicitlyEmpty: enabled.Count == 0);
                return;
            }
        }

        // Fallback tier three: all books. Left as constructed.
    }

    private void Select(IEnumerable<string> codes, bool explicitlyEmpty)
    {
        var resolved = codes
            .Select(c => (Code: c, Id: catalog.IdFor(c)))
            .Where(x => x.Id is not null)
            .DistinctBy(x => x.Id)
            .OrderBy(x => x.Id)
            .ToList();

        IsUnrestricted = false;
        BookIds = resolved.Select(x => x.Id!.Value).ToList();
        BookCodes = resolved.Select(x => x.Code).ToList();
        ExplicitlyEmpty = explicitlyEmpty;
        CacheKey = explicitlyEmpty ? "none" : string.Join(',', BookIds);
    }
}

public static class BookFilterMiddleware
{
    /// <summary>
    /// Resolves the request's book selection before output caching runs, so the cache key can vary
    /// by the *resolved* set (two callers with different <see cref="UserBookPreference"/> rows and
    /// no `?books=` must not share a cache entry) and so every handler downstream sees a resolved
    /// filter without having to ask for one.
    /// </summary>
    public static IApplicationBuilder UseBookFilter(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            if (ctx.Request.Path.StartsWithSegments("/api"))
            {
                await ctx.RequestServices.GetRequiredService<BookFilter>().ResolveAsync(ctx);
            }

            await next();
        });
}
