using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Auth;
using WFRP.Api.Authorization;
using WFRP.Api.Data;

namespace WFRP.Api.Endpoints;

public record CompleteProfileRequest(string DisplayName);

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/auth");

        group.MapGet("/login/{provider}", (string provider) =>
        {
            var scheme = provider switch
            {
                "google" => GoogleDefaults.AuthenticationScheme,
                "discord" => DiscordAuthenticationExtensions.SchemeName,
                _ => null
            };

            return scheme is null
                ? Results.NotFound()
                : Results.Challenge(new AuthenticationProperties { RedirectUri = "/" }, [scheme]);
        });

        // Not a state-changing endpoint — just hands the caller the token pair it needs to make one.
        group.MapGet("/antiforgery-token", (IAntiforgery antiforgery, HttpContext ctx) =>
        {
            var tokens = antiforgery.GetAndStoreTokens(ctx);
            return Results.Ok(new { token = tokens.RequestToken });
        });

        group.MapPost("/complete-profile", async (CompleteProfileRequest req, HttpContext ctx, AppDbContext db) =>
        {
            var authResult = await ctx.AuthenticateAsync(AllowlistValidation.ProvisionalScheme);
            if (!authResult.Succeeded || authResult.Principal is null)
            {
                return Results.Unauthorized();
            }

            if (string.IsNullOrWhiteSpace(req.DisplayName))
            {
                return Results.BadRequest(new ErrorEnvelope(
                    "display_name_required", "Display name is required.", "displayName"));
            }

            var provider = authResult.Principal.FindFirst(AllowlistValidation.ProviderClaim)?.Value!;
            var subjectId = authResult.Principal.FindFirst(AllowlistValidation.ProviderSubjectIdClaim)?.Value!;

            var isAllowed = await db.AllowlistEntries
                .AnyAsync(e => e.Provider == provider && e.ProviderSubjectId == subjectId);
            if (!isAllowed)
            {
                return Results.Unauthorized();
            }

            if (await db.AppUsers.AnyAsync(u => u.DisplayName == req.DisplayName))
            {
                return Results.Conflict(new ErrorEnvelope(
                    "display_name_taken", "That display name is already in use.", "displayName"));
            }

            var user = new AppUser
            {
                Id = Guid.NewGuid(),
                Provider = provider,
                ProviderSubjectId = subjectId,
                DisplayName = req.DisplayName,
                CreatedUtc = DateTime.UtcNow
            };
            db.AppUsers.Add(user);

            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                return Results.Conflict(new ErrorEnvelope(
                    "display_name_taken", "That display name is already in use.", "displayName"));
            }

            await ctx.SignOutAsync(AllowlistValidation.ProvisionalScheme);
            await ctx.SignInAsync(AllowlistValidation.SessionScheme, AllowlistValidation.BuildSessionPrincipal(user),
                new AuthenticationProperties { IsPersistent = true });

            return Results.Created($"/api/auth/me", new { id = user.Id, displayName = user.DisplayName });
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapPost("/logout", async (HttpContext ctx) =>
        {
            await ctx.SignOutAsync(AllowlistValidation.SessionScheme);
            await ctx.SignOutAsync(AllowlistValidation.ProvisionalScheme);
            return Results.NoContent();
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapGet("/me", (HttpContext ctx) =>
        {
            var id = ctx.User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            var displayName = ctx.User.FindFirst(AllowlistValidation.DisplayNameClaim)?.Value;
            return Results.Ok(new { id, displayName });
        }).RequireAuthorization();
    }
}
