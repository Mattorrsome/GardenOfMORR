using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Auth;
using WFRP.Api.Data;

namespace WFRP.Api.Authorization;

/// <summary>
/// "Does the caller's own record say they're authorized to act here" — checked live against the
/// database, never a hardcoded id and never a trusted OAuth claim. Story 14+'s ownership checks
/// (OwnerId == caller) and cross-reference checks follow this exact shape.
/// </summary>
public class AdminRequirement : IAuthorizationRequirement;

public class AdminRequirementHandler(AppDbContext db) : AuthorizationHandler<AdminRequirement>
{
    protected override async Task HandleRequirementAsync(
        AuthorizationHandlerContext context, AdminRequirement requirement)
    {
        var provider = context.User.FindFirst(AllowlistValidation.ProviderClaim)?.Value;
        var subjectId = context.User.FindFirst(AllowlistValidation.ProviderSubjectIdClaim)?.Value;
        if (provider is null || subjectId is null)
        {
            return;
        }

        var isAdmin = await db.AllowlistEntries
            .AnyAsync(e => e.Provider == provider && e.ProviderSubjectId == subjectId && e.IsAdmin);

        if (isAdmin)
        {
            context.Succeed(requirement);
        }
    }
}
