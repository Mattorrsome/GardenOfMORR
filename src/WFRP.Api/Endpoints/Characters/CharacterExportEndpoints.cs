using System.Text;
using System.Text.Json.Nodes;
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
using WFRP.Api.Export.Sheet;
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

        group.MapGet("/{id:guid}/export.md", (Guid id, bool? talents, bool? qualities, bool? spells, HttpContext ctx, AppDbContext appDb,
            RulesDbContext rulesDb, IBookFilter books, ILogger<CharacterStatBlockDto> log, CancellationToken ct) =>
            ExportTextAsync(id, new(talents == true, qualities == true, spells == true), ctx, appDb, rulesDb, books, log, plain: false, ct));

        group.MapGet("/{id:guid}/export.txt", (Guid id, bool? talents, bool? qualities, bool? spells, HttpContext ctx, AppDbContext appDb,
            RulesDbContext rulesDb, IBookFilter books, ILogger<CharacterStatBlockDto> log, CancellationToken ct) =>
            ExportTextAsync(id, new(talents == true, qualities == true, spells == true), ctx, appDb, rulesDb, books, log, plain: true, ct));

        // The real character sheet with the character written on it (SheetPdf); player characters only.
        group.MapGet("/{id:guid}/export.pdf",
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

            var document = load.Document!;
            if (document["kind"]?.GetValue<string>() != "pc")
            {
                return TypedResults.BadRequest(new ErrorEnvelope("pdf_pc_only", "PDF export is for player characters only.", null));
            }

            // The Advancement profile table's rows (Starting / Advance / Current); none without a career.
            var advancement = await AdvancementStateLoader.LoadAsync(rulesDb, document, ct);
            var sheet = CharacterSheetProjection.Build(document, dto, load.Rules!, advancement.IsSuccess ? advancement.Value.Profile : []);
            return TypedResults.File(SheetPdf.Render(sheet, log), "application/pdf", FileName(dto.Name, "pdf"));
        }).RequireRateLimiting("export-image");

        group.MapGet("/{id:guid}/export.png",
            async Task<Results<FileContentHttpResult, JsonHttpResult<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, bool? talents, bool? qualities, bool? spells, HttpContext ctx, AppDbContext appDb, ICharacterImageRenderer renderer,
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

            var outcome = await renderer.RenderAsync(id, new(talents == true, qualities == true, spells == true), SessionCookie(ctx, cookies), ct);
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

    /// <summary>`export.md` / `export.txt` (<paramref name="plain"/>): one load, one writer walk.</summary>
    private static async Task<Results<FileContentHttpResult, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
        ExportTextAsync(Guid id, ExportDescriptions show, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books,
            ILogger log, bool plain, CancellationToken ct)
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

        return TypedResults.File(Encoding.UTF8.GetBytes(CompactCardWriter.Write(CompactCard.From(dto) with { Fate = CompactCard.CurrentFate(load.Document!) }, show, plain)),
            plain ? "text/plain; charset=utf-8" : "text/markdown; charset=utf-8", FileName(dto.Name, plain ? "txt" : "md"));
    }

    private enum Miss { None, Unauthorized, NotFound, Unreadable }

    private sealed record Load(CharacterStatBlockDto? Dto, Miss Miss, ErrorEnvelope? Error,
        JsonObject? Document = null, ResolvedRules? Rules = null);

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
        return new Load(CharacterStatBlockProjection.Build(row.Id, row.Name, document, rules, books, log), Miss.None, null, document, rules);
    }
}
