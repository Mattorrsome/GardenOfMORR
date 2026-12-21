using System.Security.Claims;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Data;

namespace WFRP.Api.Endpoints;

public record AddAllowlistRequest(string Provider, string ProviderSubjectId);
public record BlockRequest(string DisplayName);

public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/admin/allowlist").RequireAuthorization("Admin");

        group.MapGet("/", async (AppDbContext db) =>
        {
            var entries = await db.AllowlistEntries.ToListAsync();
            var users = await db.AppUsers.ToListAsync();

            var result = entries.Select(e => new
            {
                provider = e.Provider,
                providerSubjectId = e.ProviderSubjectId,
                isAdmin = e.IsAdmin,
                linkedDisplayName = users
                    .FirstOrDefault(u => u.Provider == e.Provider && u.ProviderSubjectId == e.ProviderSubjectId)
                    ?.DisplayName
            });

            return Results.Ok(result);
        });

        group.MapPost("/", async (AddAllowlistRequest req, AppDbContext db) =>
        {
            var exists = await db.AllowlistEntries
                .AnyAsync(e => e.Provider == req.Provider && e.ProviderSubjectId == req.ProviderSubjectId);
            if (exists)
            {
                return Results.Conflict(new ErrorEnvelope(
                    "allowlist_entry_exists", "This provider/subject pair is already allowlisted.", "providerSubjectId"));
            }

            var entry = new AllowlistEntry
            {
                Id = Guid.NewGuid(),
                Provider = req.Provider,
                ProviderSubjectId = req.ProviderSubjectId,
                IsAdmin = false,
                CreatedUtc = DateTime.UtcNow
            };

            db.AllowlistEntries.Add(entry);

            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                return Results.Conflict(new ErrorEnvelope(
                    "allowlist_entry_exists", "This provider/subject pair is already allowlisted.", "providerSubjectId"));
            }

            return Results.Created($"/api/admin/allowlist/{entry.Provider}/{entry.ProviderSubjectId}", new
            {
                provider = entry.Provider,
                providerSubjectId = entry.ProviderSubjectId,
                isAdmin = entry.IsAdmin
            });
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapDelete("/{provider}/{providerSubjectId}", async (string provider, string providerSubjectId, AppDbContext db) =>
        {
            var entry = await db.AllowlistEntries
                .SingleOrDefaultAsync(e => e.Provider == provider && e.ProviderSubjectId == providerSubjectId);
            if (entry is null)
            {
                return Results.NotFound();
            }

            db.AllowlistEntries.Remove(entry);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();
 
        MapBlocks(app);
    }

    private static void MapBlocks(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/admin/blocks").RequireAuthorization("Admin");

        group.MapGet("/", async Task<Ok<object[]>> (AppDbContext db) =>
        {
            var blocks = await db.BlockedAccounts.ToListAsync();
            var users = await db.AppUsers.ToListAsync();
            return TypedResults.Ok(blocks.Select(b => (object)new
            {
                provider = b.Provider,
                providerSubjectId = b.ProviderSubjectId,
                linkedDisplayName = users
                    .FirstOrDefault(u => u.Provider == b.Provider && u.ProviderSubjectId == b.ProviderSubjectId)
                    ?.DisplayName
            }).ToArray());
        });

        group.MapPost("/", async Task<Results<Created<object>, BadRequest<ErrorEnvelope>, NotFound<ErrorEnvelope>, Conflict<ErrorEnvelope>>> (
            BlockRequest req, ClaimsPrincipal caller, AppDbContext db) =>
        {
            var name = req.DisplayName?.Trim();
            if (string.IsNullOrEmpty(name))
            {
                return TypedResults.BadRequest(new ErrorEnvelope("display_name_required", "Enter the display name to block.", "displayName"));
            }

            var user = await db.AppUsers.FirstOrDefaultAsync(u => u.DisplayName == name);
            if (user is null)
            {
                return TypedResults.NotFound(new ErrorEnvelope("user_not_found", "No user has that display name.", "displayName"));
            }

            if (user.Id.ToString() == caller.FindFirst(ClaimTypes.NameIdentifier)?.Value)
            {
                return TypedResults.BadRequest(new ErrorEnvelope("cannot_block_self", "You cannot block your own account.", "displayName"));
            }

            var exists = await db.BlockedAccounts
                .AnyAsync(b => b.Provider == user.Provider && b.ProviderSubjectId == user.ProviderSubjectId);
            if (exists)
            {
                return TypedResults.Conflict(AlreadyBlocked);
            }

            db.BlockedAccounts.Add(new BlockedAccount
            {
                Id = Guid.NewGuid(),
                Provider = user.Provider,
                ProviderSubjectId = user.ProviderSubjectId,
                CreatedUtc = DateTime.UtcNow
            });

            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                return TypedResults.Conflict(AlreadyBlocked);
            }

            return TypedResults.Created(
                $"/api/admin/blocks/{user.Provider}/{user.ProviderSubjectId}",
                (object)new { provider = user.Provider, providerSubjectId = user.ProviderSubjectId });
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapDelete("/{provider}/{providerSubjectId}", async Task<Results<NoContent, NotFound>> (
            string provider, string providerSubjectId, AppDbContext db) =>
        {
            var block = await db.BlockedAccounts
                .SingleOrDefaultAsync(b => b.Provider == provider && b.ProviderSubjectId == providerSubjectId);
            if (block is null)
            {
                return TypedResults.NotFound();
            }

            db.BlockedAccounts.Remove(block);
            await db.SaveChangesAsync();
            return TypedResults.NoContent();
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();
    }

    private static readonly ErrorEnvelope AlreadyBlocked =
        new("block_exists", "This account is already blocked.", "displayName");
}
