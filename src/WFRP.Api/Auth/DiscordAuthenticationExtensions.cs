using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.OAuth;
using WFRP.Api.Data;

namespace WFRP.Api.Auth;

/// <summary>
/// Discord via the built-in generic OAuth2 handler (Microsoft.AspNetCore.Authentication.OAuth) —
/// no third-party Discord package, configured by hand against Discord's real endpoints.
/// </summary>
public static class DiscordAuthenticationExtensions
{
    public const string SchemeName = "Discord";

    public static AuthenticationBuilder AddDiscordAuthentication(
        this AuthenticationBuilder builder, IConfiguration configuration)
    {
        return builder.AddOAuth(SchemeName, options =>
        {
            // Placeholder, not a secret — see the matching comment on the Google options above.
            options.ClientId = configuration["Authentication:Discord:ClientId"] ?? "unconfigured";
            options.ClientSecret = configuration["Authentication:Discord:ClientSecret"] ?? "unconfigured";
            options.CallbackPath = "/signin-discord";
            options.SignInScheme = AllowlistValidation.ProvisionalScheme; // overridden in OnTicketReceived

            options.AuthorizationEndpoint = "https://discord.com/api/oauth2/authorize";
            options.TokenEndpoint = "https://discord.com/api/oauth2/token";
            options.UserInformationEndpoint = "https://discord.com/api/users/@me";
            options.Scope.Add("identify");

            options.ClaimActions.MapJsonKey(ClaimTypes.NameIdentifier, "id");
            options.ClaimActions.MapJsonKey("username", "username");

            options.Events = new OAuthEvents
            {
                OnRemoteFailure = AllowlistValidation.HandleRemoteFailureAsync,
                OnCreatingTicket = async ctx =>
                {
                    using var request = new HttpRequestMessage(HttpMethod.Get, ctx.Options.UserInformationEndpoint);
                    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", ctx.AccessToken);
                    using var response = await ctx.Backchannel.SendAsync(
                        request, HttpCompletionOption.ResponseHeadersRead, ctx.HttpContext.RequestAborted);
                    response.EnsureSuccessStatusCode();

                    using var user = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                    ctx.RunClaimActions(user.RootElement);
                },
                OnTicketReceived = async ctx =>
                {
                    var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
                    var subjectId = ctx.Principal!.FindFirst(ClaimTypes.NameIdentifier)?.Value!;
                    var result = await AllowlistValidation.HandleExternalLoginAsync(ctx.HttpContext, db, SchemeName, subjectId);
                    await result.ExecuteAsync(ctx.HttpContext);
                    ctx.HandleResponse();
                }
            };
        });
    }
}
