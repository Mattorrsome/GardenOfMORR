using System.Text;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Export;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class StatBlocksEndpoints
{
    /// <summary>Johann Schmidt's kind: the slaughter-margin simulator's opponent, loaded directly by
    /// that simulator -- backend data, never a browsable bestiary entry.</summary>
    private const string BenchmarkKind = "Benchmark";

    public static void MapStatBlocksEndpoints(this IEndpointRouteBuilder app)
    {
        var statBlocks = app.MapGroup("/statblocks");

        statBlocks.MapGet("", async (string? kind, string? faction, string? q,
            RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var roots = db.StatBlocks.Where(s => s.Kind != BenchmarkKind);
            if (!string.IsNullOrWhiteSpace(kind))
            {
                roots = roots.Where(s => s.Kind == kind);
            }

            if (!string.IsNullOrWhiteSpace(faction))
            {
                roots = roots.Where(s => s.Faction == faction);
            }

            if (!string.IsNullOrWhiteSpace(q))
            {
                roots = roots.Where(s => EF.Functions.Like(s.Name, LikeSearch.ContainsPattern(q), "\\"));
            }

            var rows = await RulesQuery.ResolveAsync(
                roots.OrderBy(s => s.Name).ThenBy(s => s.Slug),
                db.StatBlocks.IgnoreQueryFilters().Include(s => s.SourceBook).Include(s => s.Race),
                ct);

            var careers = await CareerReferences.ResolveAsync(db, rows.Select(s => s.CareerSlug), ct);
            return TypedResults.Ok(rows
                .Select(s => s.ToSummary(careers.For(s.CareerSlug)))
                .ToList().AsList(books));
        });

        statBlocks.MapGet("/{slug}", async Task<Results<Ok<StatBlockDetailDto>, NotFound<ErrorEnvelope>>>
            (string slug, RulesDbContext db, CancellationToken ct) =>
            await LoadDetailAsync(db, slug, ct) is { } d ? TypedResults.Ok(d) : NotFound(slug));

        foreach (var plain in new[] { false, true })
        {
            statBlocks.MapGet(plain ? "/{slug}/export.txt" : "/{slug}/export.md",
                async Task<Results<FileContentHttpResult, NotFound<ErrorEnvelope>>>
                (string slug, bool? talents, bool? qualities, bool? spells, RulesDbContext db, CancellationToken ct) =>
                await LoadDetailAsync(db, slug, ct) is { } d
                    ? TypedResults.File(
                        Encoding.UTF8.GetBytes(CompactCardWriter.Write(
                            CompactCard.From(d), new(talents == true, qualities == true, spells == true), plain)),
                        plain ? "text/plain; charset=utf-8" : "text/markdown; charset=utf-8",
                        CharacterExportEndpoints.FileName(d.Slug, plain ? "txt" : "md"))
                    : NotFound(slug));
        }

        // Anonymous like every rules route, so rate-limited per user or per IP.
        statBlocks.MapGet("/{slug}/export.png",
            async Task<Results<FileContentHttpResult, NotFound<ErrorEnvelope>, JsonHttpResult<ErrorEnvelope>>>
            (string slug, bool? talents, bool? qualities, bool? spells, string? books, HttpContext ctx, RulesDbContext db,
                IStatBlockImageRenderer renderer, IOptionsMonitor<CookieAuthenticationOptions> cookies, CancellationToken ct) =>
        {
            if (await LoadDetailAsync(db, slug, ct) is not { } d)
            {
                return NotFound(slug);
            }

            var outcome = await renderer.RenderAsync(d.Slug, new(talents == true, qualities == true, spells == true), books,
                CharacterExportEndpoints.SessionCookie(ctx, cookies), ct);
            return outcome.Png is { } png
                ? TypedResults.File(png, "image/png", CharacterExportEndpoints.FileName(d.Slug, "png"))
                : TypedResults.Json(new ErrorEnvelope("image_unavailable",
                    "Image export is unavailable right now; the text export still works.", null),
                    statusCode: StatusCodes.Status503ServiceUnavailable);
        })
        // Never output-cached (overrides the group's 1-day "rules" policy): anonymous PNGs would fill
        // the cache's memory on a 512MB host already running Chromium. The ETag/304 filter still applies.
        .CacheOutput(p => p.NoCache())
        .RequireRateLimiting("export-image");
    }

    internal static NotFound<ErrorEnvelope> NotFound(string slug) => TypedResults.NotFound(new ErrorEnvelope(
        "statblock_not_found", $"No stat block with slug '{slug}'.", "slug"));

    /// <summary>The bestiary detail for a slug under the caller's book filter; null when absent or a Benchmark.</summary>
    internal static async Task<StatBlockDetailDto?> LoadDetailAsync(RulesDbContext db, string slug, CancellationToken ct)
    {
        var rows = await RulesQuery.ResolveAsync(
            db.StatBlocks.Where(s => s.Slug == slug && s.Kind != BenchmarkKind),
            db.StatBlocks.IgnoreQueryFilters().WithDetail(),
            ct);
        if (rows.Count == 0)
        {
            return null;
        }

        var careers = await CareerReferences.ResolveAsync(db, [rows[0].CareerSlug], ct);
        return rows[0].ToDetail(careers.For(rows[0].CareerSlug), await TestTotalsInput.CatalogAsync(db, ct));
    }
}

/// <summary>The one include-and-map for a stat block's detail, shared by the bestiary and the encounter runner.</summary>
public static class StatBlockDetails
{
    public static IQueryable<StatBlock> WithDetail(this IQueryable<StatBlock> query) => query
        .Include(s => s.SourceBook)
        .Include(s => s.Race)
        .Include(s => s.Characteristics)
        .Include(s => s.Skills).ThenInclude(x => x.Skill)
        .Include(s => s.Talents).ThenInclude(x => x.Talent).ThenInclude(t => t.TestBonuses).ThenInclude(b => b.Skill)
        .Include(s => s.Weapons).ThenInclude(x => x.Weapon)
            .ThenInclude(w => w.QualityLinks).ThenInclude(l => l.Quality).ThenInclude(q => q.SourceBook)
        .Include(s => s.Armour)
        .Include(s => s.Trappings).ThenInclude(x => x.Trapping)
        // Joined to the rule's full text: the response carries the rule, never the
        // `See X for rules` pointer the book prints.
        .Include(s => s.SpecialRules).ThenInclude(x => x.SpecialRule).ThenInclude(r => r.TestBonuses).ThenInclude(b => b.Skill)
        .Include(s => s.Lores).ThenInclude(x => x.Lore).ThenInclude(l => l.Spells)
        .Include(s => s.Spells).ThenInclude(x => x.Spell).ThenInclude(sp => sp.Lore);

    /// <summary>A referenced stat block regardless of the caller's book selection (a reference keeps
    /// working when its book is toggled off); null when the slug no longer exists.</summary>
    public static async Task<StatBlockDetailDto?> LoadIgnoringFilterAsync(RulesDbContext db, string slug, CancellationToken ct)
    {
        var row = await db.StatBlocks.IgnoreQueryFilters().WithDetail().AsSplitQuery()
            .FirstOrDefaultAsync(s => s.Slug == slug, ct);
        if (row is null)
        {
            return null;
        }

        var careers = await CareerReferences.ResolveAsync(db, [row.CareerSlug], ct);
        return row.ToDetail(careers.For(row.CareerSlug), await TestTotalsInput.CatalogAsync(db, ct));
    }
}
