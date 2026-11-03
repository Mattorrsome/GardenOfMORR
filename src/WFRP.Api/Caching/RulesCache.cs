using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Net.Http.Headers;
using WFRP.Api.Filtering;

namespace WFRP.Api.Caching;

/// <summary>
/// The deployment's identity. `rules.sqlite` is baked into the image and never changes at runtime
/// (AD-9), so this single value carries the same guarantee a payload hash would — and costs one
/// string instead of re-serialising every response to prove something already known. Without a
/// configured id it is the assembly's module version id, which changes on every compile, so a code
/// change that reshapes a response is a new identity too.
/// </summary>
public sealed class BuildIdentity(IConfiguration config)
{
    public string Value { get; } =
        config["Rules:BuildId"]
        ?? typeof(BuildIdentity).Assembly.ManifestModule.ModuleVersionId.ToString();
}

/// <summary>
/// Strong <c>ETag</c> + <c>Cache-Control: public, no-cache</c> on every rules response. The tag is
/// build identity + route + query + the *resolved* book set: two requests within one deployment
/// always agree, and a redeploy changes every tag. <c>no-cache</c> makes the browser revalidate
/// every time -- an unchanged response is a cheap 304, and an update is seen at once rather than
/// served stale from a year-long cache.
/// </summary>
public sealed class RulesCacheHeadersFilter(BuildIdentity build) : IEndpointFilter
{
    public const string OutputCachePolicy = "rules";

    private static readonly CacheControlHeaderValue Revalidate = new()
    {
        Public = true,
        NoCache = true,
    };

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var http = ctx.HttpContext;
        var books = http.RequestServices.GetRequiredService<IBookFilter>();
        var etag = Tag(build.Value, http.Request.Path, http.Request.QueryString.Value, books.CacheKey);

        if (http.Request.Headers.IfNoneMatch.Any(v => v == "*" || v == etag))
        {
            SetHeaders(http, etag);
            return TypedResults.StatusCode(StatusCodes.Status304NotModified);
        }

        var result = await next(ctx);

        // A refusal is not the immutable artifact and must not carry its ETag.
        // Results<T1, T2> carries the real result inside it, so unwrap before reading the status.
        var written = result is INestedHttpResult nested ? nested.Result : result;
        if (written is not IStatusCodeHttpResult { StatusCode: >= 400 })
        {
            SetHeaders(http, etag);
        }

        return result;
    }

    private static void SetHeaders(HttpContext http, string etag)
    {
        http.Response.Headers.ETag = etag;
        http.Response.GetTypedHeaders().CacheControl = Revalidate;
    }

    private static string Tag(string buildId, string path, string? query, string bookKey)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes($"{buildId}\n{path}\n{query}\n{bookKey}"));
        return $"\"{Convert.ToHexStringLower(bytes)[..32]}\"";
    }
}
