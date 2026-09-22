using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;

namespace WFRP.Api.Endpoints.Characters;

/// <summary>The wire shape for a saved character: the raw document plus the row's own bookkeeping columns.</summary>
public record CharacterResponseDto(Guid Id, int SchemaVersion, string Name, JsonNode? Document, DateTime CreatedUtc, DateTime UpdatedUtc);

/// <summary>
/// Owner-scoped CRUD over <see cref="CharacterDocument"/> (data-model.md §2.1, §2.5). Every write
/// runs the same three-stage pipeline: <see cref="CharacterInvariants"/> first (pure, gives the
/// human rule-text refusal AD-3 wants for the write-time invariants the schema either can't express
/// or expresses only as a generic `additionalProperties` violation), then
/// <see cref="CharacterSchemaValidator"/> (the authoritative shape contract), then
/// <see cref="CharacterReferenceValidator"/> (AD-11, needs a database round-trip so it runs last).
/// A non-owner request for an existing id returns 404, never 403 — <c>AuthEndpoints.cs</c>'s
/// existence-hiding precedent. Handlers return <c>TypedResults</c> behind an explicit
/// <c>Results&lt;...&gt;</c> union, per AGENTS.md's Minimal API guidance and `CareersEndpoints.cs`'s
/// precedent, so the generated OpenAPI document is honest about every response shape.
/// </summary>
public static class CharacterEndpoints
{
    public static void MapCharacterEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/characters").RequireAuthorization();

        group.MapPost("/", async Task<Results<Created<CharacterResponseDto>, BadRequest<ErrorEnvelope>, UnauthorizedHttpResult>>
            (JsonElement body, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var error = await ValidateAsync(body, rulesDb, ct);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            var now = DateTime.UtcNow;
            var row = new CharacterDocument
            {
                Id = Guid.NewGuid(),
                OwnerId = userId,
                SchemaVersion = body.GetProperty("schemaVersion").GetInt32(),
                Name = body.GetProperty("name").GetString() ?? "",
                Document = body.GetRawText(),
                CreatedUtc = now,
                UpdatedUtc = now
            };

            appDb.Characters.Add(row);
            await appDb.SaveChangesAsync(ct);

            return TypedResults.Created($"/api/characters/{row.Id}", Project(row));
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapGet("/{id:guid}", async Task<Results<Ok<CharacterResponseDto>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var row = await appDb.Characters.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);

            if (row is null)
            {
                return TypedResults.NotFound();
            }

            return TryProject(row, out var dto, out var error)
                ? TypedResults.Ok(dto!)
                : TypedResults.BadRequest(error!);
        });

        group.MapGet("/", async Task<Results<Ok<List<CharacterResponseDto>>, BadRequest<ErrorEnvelope>, UnauthorizedHttpResult>>
            (HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var rows = await appDb.Characters.AsNoTracking()
                .Where(c => c.OwnerId == userId)
                .OrderBy(c => c.Name)
                .ToListAsync(ct);

            var projected = new List<CharacterResponseDto>();
            foreach (var row in rows)
            {
                if (!TryProject(row, out var dto, out var error))
                {
                    return TypedResults.BadRequest(error!);
                }

                projected.Add(dto!);
            }

            return TypedResults.Ok(projected);
        });

        group.MapPut("/{id:guid}", async Task<Results<Ok<CharacterResponseDto>, BadRequest<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, JsonElement body, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            var error = await ValidateAsync(body, rulesDb, ct);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            existing.SchemaVersion = body.GetProperty("schemaVersion").GetInt32();
            existing.Name = body.GetProperty("name").GetString() ?? "";
            existing.Document = body.GetRawText();
            existing.UpdatedUtc = DateTime.UtcNow;

            try
            {
                await appDb.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException)
            {
                // Deleted by a concurrent request between the ownership fetch above and this save --
                // the row is gone, so the existence-hiding 404 is the right answer, not a 500.
                return TypedResults.NotFound();
            }

            return TypedResults.Ok(Project(existing));
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapDelete("/{id:guid}", async Task<Results<NoContent, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, CancellationToken ct) =>
        {
            if (!TryGetUserId(ctx, out var userId))
            {
                return TypedResults.Unauthorized();
            }

            var existing = await appDb.Characters.FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
            if (existing is null)
            {
                return TypedResults.NotFound();
            }

            appDb.Characters.Remove(existing);

            try
            {
                await appDb.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException)
            {
                // Already gone by the time the delete landed -- still a 404, not a 500.
                return TypedResults.NotFound();
            }

            return TypedResults.NoContent();
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();
    }

    private static async Task<ErrorEnvelope?> ValidateAsync(JsonElement body, RulesDbContext rulesDb, CancellationToken ct)
    {
        var invariantError = CharacterInvariants.Validate(body).FirstOrDefault();
        if (invariantError is not null)
        {
            return invariantError;
        }

        var schemaError = CharacterSchemaValidator.Validate(body);
        if (schemaError is not null)
        {
            return schemaError;
        }

        return await CharacterReferenceValidator.ValidateAsync(rulesDb, body, ct);
    }

    /// <summary>
    /// Migrates a stale-version row up to <see cref="CharacterSchemaValidator.CurrentVersion"/> in
    /// memory before returning it -- §2.3's "migrates on read via a pure v(n) → v(n+1) function;
    /// the document is rewritten on next save. No in-place database migration of jsonb." The row
    /// itself is untouched; only a subsequent PUT of this same (now v2) document persists it.
    /// </summary>
    private static CharacterResponseDto Project(CharacterDocument row)
    {
        var document = JsonNode.Parse(row.Document);
        var schemaVersion = row.SchemaVersion;

        if (document is not null && schemaVersion < CharacterSchemaValidator.CurrentVersion)
        {
            document = CharacterMigrations.Migrate(document, schemaVersion, CharacterSchemaValidator.CurrentVersion);
            schemaVersion = CharacterSchemaValidator.CurrentVersion;
        }

        return new(row.Id, schemaVersion, row.Name, document, row.CreatedUtc, row.UpdatedUtc);
    }

    /// <summary>
    /// <see cref="Project"/>, guarded: an unregistered migration version or a corrupted
    /// non-object document (<c>CharacterMigrations.Migrate</c>/<c>JsonNode.AsObject()</c>'s
    /// <see cref="InvalidOperationException"/>) is data corruption at read time, not a request this
    /// caller can fix by retrying -- still an AD-3 <see cref="ErrorEnvelope"/>, never an unhandled
    /// 500, consistent with every other write path in this file.
    /// </summary>
    private static bool TryProject(CharacterDocument row, out CharacterResponseDto? result, out ErrorEnvelope? error)
    {
        try
        {
            result = Project(row);
            error = null;
            return true;
        }
        catch (InvalidOperationException ex)
        {
            result = null;
            error = new ErrorEnvelope("character_migration_failed", $"Couldn't read this character: {ex.Message}", null);
            return false;
        }
    }

    private static bool TryGetUserId(HttpContext ctx, out Guid userId) =>
        Guid.TryParse(ctx.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out userId);
}
