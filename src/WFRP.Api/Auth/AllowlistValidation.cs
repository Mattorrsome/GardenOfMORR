using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;

namespace WFRP.Api.Auth;

/// <summary>
/// The refusal/first-login/returning-login decision shared by every provider's OnTicketReceived,
/// plus the per-request revocation recheck (OnValidatePrincipal) for both cookie schemes.
///
/// Sign-in is open to any verified account; the only gate is the BlockedAccounts table
/// (AllowlistEntries is now just the admin flag). This is the security-critical surface:
/// blocking an account must end its session on its very next request, not on next cookie expiry.
/// </summary>
public static class AllowlistValidation
{
    public const string SessionScheme = "Session";
    public const string ProvisionalScheme = "Provisional";

    public const string ProviderClaim = "provider";
    public const string ProviderSubjectIdClaim = "providerSubjectId";
    public const string DisplayNameClaim = "displayName";

    public static readonly TimeSpan ProvisionalLifetime = TimeSpan.FromMinutes(10);

    /// <summary>
    /// Called once a provider (Google/Discord — or the test simulator) hands back a verified
    /// (Provider, ProviderSubjectId). Refuses a blocked account, issues a provisional cookie, or
    /// issues a real session cookie. Never called with an unverified pair.
    /// </summary>
    public static async Task<IResult> HandleExternalLoginAsync(
        HttpContext http, AppDbContext db, string provider, string providerSubjectId)
    {
        if (await IsBlockedAsync(db, provider, providerSubjectId))
        {
            // Names provider + subject id, nothing else (never an email or display name).
            Console.WriteLine(JsonSerializer.Serialize(new
            {
                @event = "signin_refused",
                provider,
                providerSubjectId
            }));
            return Results.Redirect("/auth/not-authorized");
        }

        var user = await db.AppUsers
            .SingleOrDefaultAsync(u => u.Provider == provider && u.ProviderSubjectId == providerSubjectId);

        if (user is null)
        {
            await http.SignInAsync(ProvisionalScheme, BuildProvisionalPrincipal(provider, providerSubjectId),
                new AuthenticationProperties
                {
                    IsPersistent = false,
                    ExpiresUtc = DateTimeOffset.UtcNow.Add(ProvisionalLifetime)
                });
            return Results.Redirect("/auth/complete-profile");
        }

        await http.SignInAsync(SessionScheme, BuildSessionPrincipal(user),
            new AuthenticationProperties { IsPersistent = true });
        return Results.Redirect("/");
    }

    /// <summary>The one block query every gate (sign-in, complete-profile, both cookie rechecks) uses.</summary>
    public static Task<bool> IsBlockedAsync(AppDbContext db, string provider, string providerSubjectId) =>
        db.BlockedAccounts.AnyAsync(b => b.Provider == provider && b.ProviderSubjectId == providerSubjectId);

    /// <summary>
    /// A provider error, cancelled consent or forged/expired callback: send the browser to the
    /// sign-in-failed page instead of letting the exception become a 500. Logs scheme + reason
    /// only — never an email or display name (AD-15, story 10).
    /// </summary>
    public static Task HandleRemoteFailureAsync(RemoteFailureContext ctx)
    {
        Console.WriteLine(JsonSerializer.Serialize(new
        {
            @event = "signin_failed",
            provider = ctx.Scheme.Name,
            reason = ctx.Failure?.Message
        }));
        ctx.Response.Redirect("/auth/sign-in-failed");
        ctx.HandleResponse();
        return Task.CompletedTask;
    }

    public static ClaimsPrincipal BuildProvisionalPrincipal(string provider, string providerSubjectId)
    {
        var identity = new ClaimsIdentity(
        [
            new Claim(ProviderClaim, provider),
            new Claim(ProviderSubjectIdClaim, providerSubjectId)
        ], ProvisionalScheme);
        return new ClaimsPrincipal(identity);
    }

    public static ClaimsPrincipal BuildSessionPrincipal(AppUser user)
    {
        var identity = new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(DisplayNameClaim, user.DisplayName),
            new Claim(ProviderClaim, user.Provider),
            new Claim(ProviderSubjectIdClaim, user.ProviderSubjectId)
        ], SessionScheme);
        return new ClaimsPrincipal(identity);
    }

    /// <summary>Real session: re-check the block list AND that the AppUser row still exists, every request.</summary>
    public static async Task ValidateSessionPrincipal(CookieValidatePrincipalContext ctx)
    {
        var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
        var provider = ctx.Principal?.FindFirst(ProviderClaim)?.Value;
        var subjectId = ctx.Principal?.FindFirst(ProviderSubjectIdClaim)?.Value;
        var userIdRaw = ctx.Principal?.FindFirst(ClaimTypes.NameIdentifier)?.Value;

        var valid = provider is not null && subjectId is not null && userIdRaw is not null
            && Guid.TryParse(userIdRaw, out var userId)
            && !await IsBlockedAsync(db, provider, subjectId)
            && await db.AppUsers.AnyAsync(u => u.Id == userId);

        if (!valid)
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync(SessionScheme);
        }
    }

    /// <summary>Provisional cookie: re-check the block list only (no AppUser exists yet).</summary>
    public static async Task ValidateProvisionalPrincipal(CookieValidatePrincipalContext ctx)
    {
        var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
        var provider = ctx.Principal?.FindFirst(ProviderClaim)?.Value;
        var subjectId = ctx.Principal?.FindFirst(ProviderSubjectIdClaim)?.Value;

        var valid = provider is not null && subjectId is not null
            && !await IsBlockedAsync(db, provider, subjectId);

        if (!valid)
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync(ProvisionalScheme);
        }
    }
}
