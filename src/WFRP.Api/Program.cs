using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Auth;
using WFRP.Api.Authorization;
using WFRP.Api.Data;
using WFRP.Api.Endpoints;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("AppDb")
        ?? throw new InvalidOperationException("Missing ConnectionStrings:AppDb")));

builder.Services.AddAntiforgery(options =>
{
    options.Cookie.Name = "XSRF-TOKEN";
    options.HeaderName = "X-XSRF-TOKEN";
});

builder.Services
    .AddAuthentication(options =>
    {
        options.DefaultScheme = AllowlistValidation.SessionScheme;
    })
    .AddCookie(AllowlistValidation.SessionScheme, options =>
    {
        options.Cookie.HttpOnly = true;
        options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.SlidingExpiration = true;
        options.ExpireTimeSpan = TimeSpan.FromDays(14);
        options.Events.OnValidatePrincipal = AllowlistValidation.ValidateSessionPrincipal;
        options.Events.OnRedirectToLogin = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    })
    .AddCookie(AllowlistValidation.ProvisionalScheme, options =>
    {
        options.Cookie.HttpOnly = true;
        options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.SlidingExpiration = false;
        options.ExpireTimeSpan = AllowlistValidation.ProvisionalLifetime;
        options.Events.OnValidatePrincipal = AllowlistValidation.ValidateProvisionalPrincipal;
        options.Events.OnRedirectToLogin = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
    })
    .AddGoogle(options =>
    {
        // Empty strings fail OAuthOptions.Validate() the moment any request is routed (every
        // request-handler scheme is probed for its callback path) — a placeholder here is not a
        // secret, it just lets the app start without real credentials configured yet.
        options.ClientId = builder.Configuration["Authentication:Google:ClientId"] ?? "unconfigured";
        options.ClientSecret = builder.Configuration["Authentication:Google:ClientSecret"] ?? "unconfigured";
        options.SignInScheme = AllowlistValidation.ProvisionalScheme; // overridden in OnTicketReceived below
        options.Events.OnTicketReceived = async ctx =>
        {
            var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
            var subjectId = ctx.Principal!.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value!;
            var result = await AllowlistValidation.HandleExternalLoginAsync(ctx.HttpContext, db, "Google", subjectId);
            await result.ExecuteAsync(ctx.HttpContext);
            ctx.HandleResponse();
        };
    })
    .AddDiscordAuthentication(builder.Configuration);

builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("Admin", p => p.Requirements.Add(new AdminRequirement()));
});
builder.Services.AddScoped<IAuthorizationHandler, AdminRequirementHandler>();

var app = builder.Build();

app.UseAuthentication();
app.UseAuthorization();

app.MapAuthEndpoints();
app.MapAdminEndpoints();

// Test-only seam: simulates a provider handing back a verified (Provider, ProviderSubjectId)
// without a real Google/Discord round-trip. Never mapped outside the "Testing" environment.
if (app.Environment.IsEnvironment("Testing"))
{
    app.MapGet("/__test/simulate-login/{provider}/{subjectId}",
        async (string provider, string subjectId, HttpContext ctx, AppDbContext db) =>
            await AllowlistValidation.HandleExternalLoginAsync(ctx, db, provider, subjectId));
}

app.Run();

public partial class Program;
