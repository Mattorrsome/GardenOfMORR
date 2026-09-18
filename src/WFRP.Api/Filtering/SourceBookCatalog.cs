using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;

namespace WFRP.Api.Filtering;

/// <summary>
/// Code → id for every <c>SourceBook</c>, read once. The artifact is immutable at runtime
/// (AD-9), so this cannot go stale within a deployment.
/// </summary>
public sealed class SourceBookCatalog(IServiceScopeFactory scopes)
{
    private readonly Lazy<IReadOnlyDictionary<string, int>> _byCode = new(() =>
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RulesDbContext>();
        return db.SourceBooks.AsNoTracking().ToDictionary(b => b.Code, b => b.Id, StringComparer.OrdinalIgnoreCase);
    }, LazyThreadSafetyMode.ExecutionAndPublication);

    public int? IdFor(string code) => _byCode.Value.TryGetValue(code, out var id) ? id : null;
}
