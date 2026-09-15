using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Data;

namespace WFRP.Api.Endpoints;

public record AddAllowlistRequest(string Provider, string ProviderSubjectId);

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
    }
}
