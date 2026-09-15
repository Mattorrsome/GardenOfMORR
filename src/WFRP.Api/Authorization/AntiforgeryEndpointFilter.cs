using Microsoft.AspNetCore.Antiforgery;
using WFRP.Api.Endpoints;

namespace WFRP.Api.Authorization;

/// <summary>
/// Every state-changing endpoint applies this filter. The OAuth challenge/callback endpoints are
/// GET redirects protected by the handler's own `state` parameter and never get this filter.
/// </summary>
public class AntiforgeryEndpointFilter(IAntiforgery antiforgery) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        try
        {
            await antiforgery.ValidateRequestAsync(context.HttpContext);
        }
        catch (AntiforgeryValidationException)
        {
            return Results.BadRequest(new ErrorEnvelope("invalid_antiforgery_token",
                "Missing or invalid anti-forgery token.", null));
        }

        return await next(context);
    }
}
