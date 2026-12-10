namespace WFRP.Api.Export;

/// <summary>Formatting shared by the compact card's adapters and writer.</summary>
internal static class MarkdownText
{
    /// <summary>`1d10+3` / `1d10` / `1d10-2` from an already-resolved damage bonus (sign formatting only,
    /// no arithmetic -- AD-13); the raw formula when the bonus is unresolved.</summary>
    internal static string DamageText(int? damage, string formula) => damage switch
    {
        null => $"1d10+{formula}",
        0 => "1d10",
        > 0 => $"1d10+{damage}",
        _ => $"1d10{damage}",
    };

    internal static string Join(string separator, params string?[] parts) =>
        string.Join(separator, parts.Where(p => !string.IsNullOrEmpty(p)));
}
