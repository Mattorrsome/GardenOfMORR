using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Data;

namespace WFRP.Api.Tests.Infrastructure;

/// <summary>Shared login/antiforgery plumbing so each test suite writes its scenario, not this boilerplate.</summary>
public static class TestAuth
{
    public static async Task<string> GetAntiforgeryTokenAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/auth/antiforgery-token");
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("token").GetString()!;
    }

    public static async Task<HttpResponseMessage> PostWithTokenAsync(HttpClient client, string url, object body, string token)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-XSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    public static async Task<HttpResponseMessage> DeleteWithTokenAsync(HttpClient client, string url, string token)
    {
        var request = new HttpRequestMessage(HttpMethod.Delete, url);
        request.Headers.Add("X-XSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    /// <summary>
    /// Seeds an admin AllowlistEntry only when isAdmin (sign-in is open to everyone else), drives the real simulate-login -> complete-profile flow, and
    /// leaves the client holding a real session cookie. Exercises production endpoints end to end;
    /// only the provider round-trip itself is simulated.
    /// </summary>
    public static async Task<Guid> CompleteFirstLoginAsync(
        HttpClient client, AppDbContext db, string provider, string providerSubjectId, string displayName, bool isAdmin = false)
    {
        if (isAdmin)
        {
            db.AllowlistEntries.Add(new AllowlistEntry
            {
                Id = Guid.NewGuid(),
                Provider = provider,
                ProviderSubjectId = providerSubjectId,
                IsAdmin = true,
                CreatedUtc = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        await client.GetAsync($"/__test/simulate-login/{provider}/{providerSubjectId}");

        var token = await GetAntiforgeryTokenAsync(client);
        var response = await PostWithTokenAsync(client, "/api/auth/complete-profile", new { displayName }, token);
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetGuid();
    }
}
