using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Advancement;

namespace WFRP.Api.Endpoints.Rules;

public static class CareersEndpoints
{
    public static void MapCareersEndpoints(this IEndpointRouteBuilder app)
    {
        var careers = app.MapGroup("/careers");

        careers.MapGet("", async (string? type, string? q, RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            var query = db.Careers.Include(c => c.SourceBook).AsQueryable();
            if (!string.IsNullOrWhiteSpace(type))
            {
                query = query.Where(c => c.Type == type);
            }

            if (!string.IsNullOrWhiteSpace(q))
            {
                query = query.Where(c => EF.Functions.Like(c.Name, LikeSearch.ContainsPattern(q), "\\"));
            }

            var rows = await query.OrderBy(c => c.Name).ThenBy(c => c.Slug).ToListAsync(ct);
            return TypedResults.Ok(rows.Select(RulesEnrichment.ToSummary).ToList().AsList(books));
        });

        // Literal segments, mapped ahead of "/{slug}" so the career viewer's graph and path are
        // never read as careers named "graph" or "path".
        careers.MapGet("/graph", async (RulesDbContext db, IBookFilter books, CancellationToken ct) =>
            TypedResults.Ok(new CareerGraphDto(
                await VisibleNodes(db).ToListAsync(ct),
                await VisibleEdges(db).ToListAsync(ct),
                books.ExplicitlyEmpty)));

        careers.MapGet("/path", async Task<Results<Ok<CareerPathDto>, BadRequest<ErrorEnvelope>, NotFound<ErrorEnvelope>>>
            (string? from, string? to, RulesDbContext db, IBookFilter books, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(to))
            {
                var field = string.IsNullOrWhiteSpace(from) ? "from" : "to";
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "parameter_required", $"Query parameter '{field}' is required.", field));
            }

            if (books.ExplicitlyEmpty)
            {
                return TypedResults.Ok(new CareerPathDto(null, null, null, true));
            }

            // The graph's own visible set: a filtered-out career is not in this GM's graph, so it
            // is neither an endpoint (404) nor a stepping stone.
            var nodes = (await VisibleNodes(db).ToListAsync(ct)).ToDictionary(n => n.Slug, StringComparer.Ordinal);
            foreach (var (field, slug) in new[] { ("from", from), ("to", to) })
            {
                if (!nodes.ContainsKey(slug))
                {
                    return TypedResults.NotFound(new ErrorEnvelope(
                        "career_not_found", $"No career with slug '{slug}'.", field));
                }
            }

            var edges = await VisibleEdges(db).ToListAsync(ct);
            var path = CareerPaths.ShortestPath(edges.Select(e => (e.From, e.To)), from, to);

            return TypedResults.Ok(new CareerPathDto(
                new CareerLinkDto(from, nodes[from].Name),
                new CareerLinkDto(to, nodes[to].Name),
                path?.Select(s => nodes[s]).ToList(),
                false));
        });

        careers.MapGet("/{slug}", async Task<Results<Ok<CareerDetailDto>, NotFound<ErrorEnvelope>>>
            (string slug, RulesDbContext db, CancellationToken ct) =>
        {
            var rows = await RulesQuery.ResolveAsync(
                db.Careers.Where(c => c.Slug == slug),
                db.Careers.IgnoreQueryFilters()
                    .Include(c => c.SourceBook)
                    .Include(c => c.Advances)
                    .Include(c => c.SkillOptions).ThenInclude(o => o.Skill)
                    .Include(c => c.TalentOptions).ThenInclude(o => o.Talent)
                    .Include(c => c.TalentOptions).ThenInclude(o => o.From).ThenInclude(f => f.Talent)
                    .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Trapping)
                    .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Weapon)
                    .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Armour)
                    .Include(c => c.Exits).ThenInclude(e => e.ToCareer)
                    .Include(c => c.Entries).ThenInclude(e => e.FromCareer),
                ct);

            return rows.Count == 0
                ? TypedResults.NotFound(new ErrorEnvelope(
                    "career_not_found", $"No career with slug '{slug}'.", "slug"))
                : TypedResults.Ok(rows[0].ToDetail());
        });
    }

    private static IQueryable<CareerGraphNodeDto> VisibleNodes(RulesDbContext db) =>
        db.Careers
            .OrderBy(c => c.Name).ThenBy(c => c.Slug)
            .Select(c => new CareerGraphNodeDto(c.Slug, c.Name, c.Type, c.Description));

    /// <summary>
    /// The one visible-edge query the graph and the path both read. An edge survives only if both
    /// of its careers do — the subqueries carry the same global filter, so a half-visible edge
    /// cannot reach the viewer or carry a path through a hidden career.
    /// </summary>
    private static IQueryable<CareerGraphEdgeDto> VisibleEdges(RulesDbContext db) =>
        db.CareerExits
            .Where(e => db.Careers.Any(c => c.Id == e.FromCareerId)
                        && db.Careers.Any(c => c.Id == e.ToCareerId))
            .OrderBy(e => e.FromCareer.Slug).ThenBy(e => e.ToCareer.Slug)
            .Select(e => new CareerGraphEdgeDto(e.FromCareer.Slug, e.ToCareer.Slug));
}
