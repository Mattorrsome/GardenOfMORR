using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace WFRP.Api.Tests.Infrastructure;

/// <summary>
/// Points the real app at the shared Testcontainers Postgres instance and enables the
/// Testing-only `/__test/simulate-login` seam in place of a real Google/Discord round-trip.
/// </summary>
public class ApiFactory(string connectionString, string? buildId = null, IReadOnlyDictionary<string, string?>? extraConfig = null) : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:AppDb"] = connectionString,
                ["Rules:DatabasePath"] = RulesDbArtifact.Path,
                ["Rules:BuildId"] = buildId ?? "test-build"
            });
            if (extraConfig is not null)
            {
                config.AddInMemoryCollection(extraConfig);
            }
        });
    }

    public HttpClient CreateAuthClient() => CreateClient(new WebApplicationFactoryClientOptions
    {
        BaseAddress = new Uri("https://localhost"), // https so Secure cookies round-trip
        AllowAutoRedirect = false
    });
}
