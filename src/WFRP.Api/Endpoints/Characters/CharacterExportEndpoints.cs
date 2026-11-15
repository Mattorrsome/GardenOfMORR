using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using WFRP.Api.Auth;
using WFRP.Api.Authorization;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Export;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Characters;

/// <summary>
/// CAP-11: the enriched projection of a saved character (`/statblock`) and the two exports built
/// on it. All three carry exactly the ownership predicate `GET /api/characters/{id}` uses (404 on a
/// miss or another user's id, 401 unauthenticated) and live in the same `RequireAuthorization()`
/// group. Rules rows are read only through <see cref="SavedCharacterResolver"/> (AD-10).
/// </summary>
public static partial class CharacterExportEndpoints
{
    public static void MapCharacterExportEndpoints(this RouteGroupBuilder group)
    {
        group.MapGet("/{id:guid}/statblock",
            async Task<Results<Ok<CharacterStatBlockDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books,
                ILogger<CharacterStatBlockDto> log, CancellationToken ct) =>
        {
            var load = await LoadAsync(id, ctx, appDb, rulesDb, books, log, ct);
            return load.Dto is { } dto ? TypedResults.Ok(dto) : load.Miss switch
            {
                Miss.Unauthorized => TypedResults.Unauthorized(),
                Miss.NotFound => TypedResults.NotFound(),
                _ when load.Error!.Code == DocumentGuards.NewerVersionCode => TypedResults.Conflict(load.Error),
                _ => TypedResults.BadRequest(load.Error!),
            };
        });

        group.MapGet("/{id:guid}/export.md",
            async Task<Results<FileContentHttpResult, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books,
                ILogger<CharacterStatBlockDto> log, CancellationToken ct) =>
        {
            var load = await LoadAsync(id, ctx, appDb, rulesDb, books, log, ct);
            if (load.Dto is not { } dto)
            {
                return load.Miss switch
                {
                    Miss.Unauthorized => TypedResults.Unauthorized(),
                    Miss.NotFound => TypedResults.NotFound(),
                    _ when load.Error!.Code == DocumentGuards.NewerVersionCode => TypedResults.Conflict(load.Error),
                    _ => TypedResults.BadRequest(load.Error!),
                };
            }

            return TypedResults.File(Encoding.UTF8.GetBytes(CharacterMarkdownWriter.Write(dto)),
                "text/markdown; charset=utf-8", FileName(dto.Name, "md"));
        });

        group.MapGet("/{id:guid}/export.txt",
            async Task<Results<FileContentHttpResult, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books,
                ILogger<CharacterStatBlockDto> log, CancellationToken ct) =>
        {
            var load = await LoadAsync(id, ctx, appDb, rulesDb, books, log, ct);
            if (load.Dto is not { } dto)
            {
                return load.Miss switch
                {
                    Miss.Unauthorized => TypedResults.Unauthorized(),
                    Miss.NotFound => TypedResults.NotFound(),
                    _ when load.Error!.Code == DocumentGuards.NewerVersionCode => TypedResults.Conflict(load.Error),
                    _ => TypedResults.BadRequest(load.Error!),
                };
            }

            return TypedResults.File(Encoding.UTF8.GetBytes(CharacterTextWriter.Write(dto)),
                "text/plain; charset=utf-8", FileName(dto.Name, "txt"));
        });

        group.MapGet("/{id:guid}/export.pdf",
            async Task<Results<FileContentHttpResult, JsonHttpResult<ErrorEnvelope>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, IPdfRenderer renderer,
                IOptionsMonitor<CookieAuthenticationOptions> cookies, CancellationToken ct) =>
        {
            if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            // Name only: the rendered document is read by the print route's own (authorised) data call.
            var name = await appDb.Characters.AsNoTracking()
                .Where(c => c.Id == id && c.OwnerId == userId).Select(c => c.Name).FirstOrDefaultAsync(ct);
            if (name is null)
            {
                return TypedResults.NotFound();
            }

            var outcome = await renderer.RenderAsync(id, SessionCookie(ctx, cookies), ct);
            return outcome.Pdf is { } pdf
                ? TypedResults.File(pdf, "application/pdf", FileName(name, "pdf"))
                : TypedResults.Json(new ErrorEnvelope("pdf_unavailable",
                    "PDF export is unavailable right now; the Markdown export still works.", null),
                    statusCode: StatusCodes.Status503ServiceUnavailable);
        });

        group.MapGet("/{id:guid}/export.png",
            async Task<Results<FileContentHttpResult, JsonHttpResult<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, ICharacterImageRenderer renderer,
                IOptionsMonitor<CookieAuthenticationOptions> cookies, CancellationToken ct) =>
        {
            if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var name = await appDb.Characters.AsNoTracking()
                .Where(c => c.Id == id && c.OwnerId == userId).Select(c => c.Name).FirstOrDefaultAsync(ct);
            if (name is null)
            {
                return TypedResults.NotFound();
            }

            var outcome = await renderer.RenderAsync(id, SessionCookie(ctx, cookies), ct);
            return outcome.Png is { } png
                ? TypedResults.File(png, "image/png", FileName(name, "png"))
                : TypedResults.Json(new ErrorEnvelope("image_unavailable",
                    "Image export is unavailable right now; the Markdown export still works.", null),
                    statusCode: StatusCodes.Status503ServiceUnavailable);
        }).RequireRateLimiting("export-image");
    }

    /// <summary>The caller's session cookie, for a headless render to make its data calls as them.</summary>
    internal static KeyValuePair<string, string>? SessionCookie(HttpContext ctx, IOptionsMonitor<CookieAuthenticationOptions> cookies)
    {
        var cookieName = cookies.Get(AllowlistValidation.SessionScheme).Cookie.Name!;
        return ctx.Request.Cookies.TryGetValue(cookieName, out var value) ? new(cookieName, value) : null;
    }

    /// <summary>`Name` reduced to `[a-z0-9-]` (no header injection possible), `character` when nothing survives.</summary>
    public static string FileName(string name, string extension)
    {
        var stem = NonSlug().Replace(name.ToLowerInvariant(), "-").Trim('-');
        return $"{(stem.Length == 0 ? "character" : stem)}.{extension}";
    }

    [GeneratedRegex("[^a-z0-9]+")]
    private static partial Regex NonSlug();

    private enum Miss { None, Unauthorized, NotFound, Unreadable }

    private sealed record Load(CharacterStatBlockDto? Dto, Miss Miss, ErrorEnvelope? Error);

    private static async Task<Load> LoadAsync(
        Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books,
        ILogger log, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return new Load(null, Miss.Unauthorized, null);
        }

        var row = await appDb.Characters.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
        if (row is null)
        {
            return new Load(null, Miss.NotFound, null);
        }

        // Same version seam `GET /{id}` uses: an AD-3 envelope, never a 500.
        if (!CharacterEndpoints.TryReadDocument(row, out var document, out var error))
        {
            return new Load(null, Miss.Unreadable, error);
        }

        var rules = await SavedCharacterResolver.ResolveAsync(rulesDb, document, ct);
        return new Load(CharacterStatBlockProjection.Build(row.Id, row.Name, document, rules, books, log), Miss.None, null);
    }
}
