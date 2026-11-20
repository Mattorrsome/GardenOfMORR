using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using WFRP.Api.Auth;
using WFRP.Api.Authorization;
using WFRP.Api.Caching;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Endpoints.Encounters;
using WFRP.Api.Endpoints.Npcs;
using WFRP.Api.Endpoints.Roll;
using WFRP.Api.Endpoints.Simulation;
using WFRP.Api.Generation;
using WFRP.Rules.Dice;
using WFRP.Api.Endpoints.Rules;
using WFRP.Api.Endpoints.Settings;
using WFRP.Api.Export;
using WFRP.Api.Filtering;
using Microsoft.Extensions.FileProviders;
using System.Threading.RateLimiting;

// §2.3/AD-6: the migration chain's registration point. One call per new version; the chain
// runner (CharacterMigrations) stays generic and knows nothing about any one version's shape.
CharacterMigrations.Register(1, CharacterMigrationV1ToV2.Transform);
CharacterMigrations.Register(2, CharacterMigrationV2ToV3.Transform);

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("AppDb")
        ?? throw new InvalidOperationException("Missing ConnectionStrings:AppDb")));

// AD-9: the rules artifact is an immutable, read-only build artifact. Mode=ReadOnly is the first
// of two guards; RulesDbContext.SaveChanges throwing is the second. It has no EF migrations —
// tools/build-rulesdb/schema.py owns the schema outright.
builder.Services.AddDbContext<RulesDbContext>((sp, options) => options
    .UseSqlite($"Data Source={RulesDbPath(sp)};Mode=ReadOnly")
    .UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking)
    // Child rows (CareerAdvance, StatBlockSkill, …) carry no SourceBookId of their own and are
    // only ever reached through their filtered parent, so the interaction EF warns about here is
    // the intended design rather than a missing filter.
    .ConfigureWarnings(w => w.Ignore(
        CoreEventId.PossibleIncorrectRequiredNavigationWithQueryFilterInteractionWarning)));

builder.Services.AddSingleton<SourceBookCatalog>();
builder.Services.AddSingleton<BuildIdentity>();
builder.Services.AddScoped<BookFilter>();
builder.Services.AddScoped<IBookFilter>(sp => sp.GetRequiredService<BookFilter>());

builder.Services.AddOutputCache(options => options.AddPolicy(
    RulesCacheHeadersFilter.OutputCachePolicy,
    policy => policy
        .Expire(TimeSpan.FromDays(1))
        .SetVaryByQuery("books", "type", "q", "lore", "kind", "faction", "includeNpcOnly", "skills", "talents")
        // Keyed on the *resolved* book set, not the raw query: two callers with different
        // UserBookPreference rows and no ?books= must not share a cache entry.
        .VaryByValue(ctx => new KeyValuePair<string, string>(
            "books", ctx.RequestServices.GetRequiredService<IBookFilter>().CacheKey))));

// Render terminates TLS and forwards plain HTTP; without this the OAuth handlers build an http://
// redirect_uri that Google/Discord reject. Render's proxy addresses are not published, so the known
// networks/proxies lists are cleared and any sender is trusted. That is safe only because the container
// is reachable solely through Render's proxy, which overwrites these headers; never copy this to a host
// whose port is exposed directly.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});

// Every cold start and redeploy replaces the container, so file-system keys would sign everyone out and
// invalidate every antiforgery token. Postgres is the one durable store on the free tier.
// ponytail: keys at rest are unencrypted (no key vault on the free tier); add ProtectKeysWith* when one exists.
builder.Services.AddDataProtection()
    .PersistKeysToDbContext<AppDbContext>()
    .SetApplicationName("GardenOfMORR");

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
        options.Events.OnRemoteFailure = AllowlistValidation.HandleRemoteFailureAsync;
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

// CAP-11: one lazily launched Chromium for export.pdf and the bestiary export.png, disposed with the host.
builder.Services.Configure<ExportOptions>(builder.Configuration.GetSection("Export"));
builder.Services.AddSingleton<PdfRenderer>();
builder.Services.AddSingleton<IPdfRenderer>(sp => sp.GetRequiredService<PdfRenderer>());
builder.Services.AddSingleton<IStatBlockImageRenderer>(sp => sp.GetRequiredService<PdfRenderer>());
builder.Services.AddSingleton<ICharacterImageRenderer>(sp => sp.GetRequiredService<PdfRenderer>());

// CAP-14: one die source per request, injected so tests can replay the book's worked examples.
builder.Services.AddScoped<IDieSource, RandomDieSource>();

// Story 29a (DW-52): per-user fixed windows on the expensive routes only. Roll and insanity-test routes
// are deliberately absent (DW-71 won't-do: the GM spams them mid-fight). In-memory is enough on one instance.
builder.Services.AddRateLimiter(options =>
{
    // Anonymous callers (only the public PNG export admits them) are partitioned by client IP;
    // UseForwardedHeaders has already put the real one in RemoteIpAddress.
    void Policy(string name, int defaultPermits, string configKey) => options.AddPolicy(name, ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            ctx.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
                ?? $"ip:{ctx.Connection.RemoteIpAddress}",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = builder.Configuration.GetValue($"RateLimits:{configKey}", defaultPermits),
                Window = TimeSpan.FromMinutes(1),
            }));

    Policy("generation", 30, "Generation");
    Policy("simulation", 5, "Simulation");
    Policy("export-image", 10, "ExportImage");
    options.OnRejected = async (ctx, ct) =>
    {
        ctx.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        var retryAfter = ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait) ? wait : TimeSpan.FromMinutes(1);
        ctx.HttpContext.Response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString();
        await ctx.HttpContext.Response.WriteAsJsonAsync(new ErrorEnvelope(
            "rate_limited", $"Too many requests. Try again in {(int)Math.Ceiling(retryAfter.TotalSeconds)} seconds.", null), ct);
    };
});

var app = builder.Build();

var rulesDbPath = RulesDbPath(app.Services);
if (!File.Exists(rulesDbPath))
{
    throw new InvalidOperationException(
        $"rules.sqlite not found at '{rulesDbPath}'. Set Rules:DatabasePath or build the artifact " +
        "with tools/build-rulesdb before starting the API.");
}

// v3 -> v4 needs the creature career slugs (an NPC's creature career bonus is never converted into
// purchases), so it registers once the rules DB is known to exist. The rules DB is immutable per deploy.
using (var scope = app.Services.CreateScope())
{
    var creatureCareerSlugs = scope.ServiceProvider.GetRequiredService<RulesDbContext>()
        .CreatureCareers.IgnoreQueryFilters().Select(c => c.Slug).ToHashSet(StringComparer.Ordinal);
    CharacterMigrations.Register(3, d => CharacterMigrationV3ToV4.Transform(d, creatureCareerSlugs));
}

// First, so the scheme every later middleware (auth challenges, cookies, redirects) sees is the client's.
app.UseForwardedHeaders();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter(); // after auth: partitions read the signed-in user

// Before UseOutputCache, so the cache key can vary by the resolved selection, and before any
// handler runs, so no endpoint can observe an unresolved filter.
app.UseBookFilter();
app.UseOutputCache();

app.MapAuthEndpoints();
app.MapAdminEndpoints();
app.MapSettingsEndpoints();
app.MapRulesEndpoints();
app.MapCharacterEndpoints();
app.MapCharacterAdvancementEndpoints();
app.MapCharacterGenerationEndpoints();
app.MapNpcGenerationEndpoints();
app.MapRollEndpoints();
app.MapSlaughterMarginEndpoints();
app.MapEncounterEndpoints();

// Static hosting of the built SPA (the spine's single-service runtime). After every endpoint, so it
// changes no existing route; the fallback serves index.html for deep links like
// /characters/:id/print but never for /api/*, where an unknown path stays a plain 404. Paths with a file
// extension are excluded too: a matched fallback endpoint makes UseStaticFiles step aside, so it must
// not match the real assets (and a missing asset should 404, not return index.html).
var spaDirectory = app.Configuration["Spa:Directory"] ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot");
if (Directory.Exists(spaDirectory))
{
    var spaFiles = new PhysicalFileProvider(spaDirectory);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = spaFiles });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = spaFiles });
    app.MapFallbackToFile("{**path:regex(^(?!api(/|$))[^.]*$)}", "index.html", new StaticFileOptions { FileProvider = spaFiles });
}

// Test-only seam: simulates a provider handing back a verified (Provider, ProviderSubjectId)
// without a real Google/Discord round-trip. Never mapped outside the "Testing" environment.
if (app.Environment.IsEnvironment("Testing"))
{
    app.MapGet("/__test/simulate-login/{provider}/{subjectId}",
        async (string provider, string subjectId, HttpContext ctx, AppDbContext db) =>
            await AllowlistValidation.HandleExternalLoginAsync(ctx, db, provider, subjectId));
}

app.Run();

static string RulesDbPath(IServiceProvider services) =>
    services.GetRequiredService<IConfiguration>()["Rules:DatabasePath"]
    ?? Path.Combine(services.GetRequiredService<IHostEnvironment>().ContentRootPath, "rules.sqlite");

public partial class Program;
