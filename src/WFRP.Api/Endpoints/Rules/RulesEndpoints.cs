using WFRP.Api.Caching;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;

namespace WFRP.Api.Endpoints.Rules;

public static class RulesEndpoints
{
    /// <summary>
    /// One root group carrying the cache policy and the ETag filter, with every rules group hung
    /// off it — so an endpoint added later gets both without anyone remembering to ask, the same
    /// way the book filter is structural rather than a discipline (AD-9, AD-10).
    ///
    /// Anonymous by design: `api-surface.md` §1 says rules content is anonymous, cacheable and
    /// book-filtered, and nothing here calls <c>RequireAuthorization()</c>.
    /// </summary>
    public static IEndpointRouteBuilder MapRulesEndpoints(this IEndpointRouteBuilder app)
    {
        var rules = app.MapGroup("/api")
            .CacheOutput(RulesCacheHeadersFilter.OutputCachePolicy)
            .AddEndpointFilter<RulesCacheHeadersFilter>();

        rules.MapBooksEndpoints();
        rules.MapCareersEndpoints();
        rules.MapSkillsEndpoints();
        rules.MapTalentsEndpoints();
        rules.MapEquipmentEndpoints();
        rules.MapLoresEndpoints();
        rules.MapSpellsEndpoints();
        rules.MapStatBlocksEndpoints();
        rules.MapTablesEndpoints();

        return app;
    }

    internal static RulesList<T> AsList<T>(this IReadOnlyList<T> items, IBookFilter books) =>
        new(items, books.ExplicitlyEmpty);
}
