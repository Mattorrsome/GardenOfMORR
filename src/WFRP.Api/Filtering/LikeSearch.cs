namespace WFRP.Api.Filtering;

/// <summary>
/// Escapes SQLite LIKE wildcards (<c>%</c>, <c>_</c>) in free-text search input so a literal
/// wildcard character in a user's query behaves as a literal, not a pattern.
/// </summary>
public static class LikeSearch
{
    public static string ContainsPattern(string term) =>
        $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
}
