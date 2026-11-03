using System.Text;
using WFRP.Api.Endpoints.Rules.Dtos;

namespace WFRP.Api.Export;

/// <summary>Formatting shared by the character and bestiary Markdown writers.</summary>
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

    internal static void Table(StringBuilder sb, string title, string[] labels, int?[] values, string suffix)
    {
        sb.Append("## ").AppendLine(title).AppendLine();
        sb.Append("| ").AppendJoin(" | ", labels).AppendLine(" |");
        sb.Append("|").Append(string.Concat(labels.Select(_ => " --- |"))).AppendLine();
        sb.Append("| ").AppendJoin(" | ", values.Select(v => v is int n ? $"{n}{suffix}" : "–")).AppendLine(" |").AppendLine();
    }

    internal static void Section(StringBuilder sb, string title, IEnumerable<string> entries)
    {
        var lines = entries.ToList();
        if (lines.Count == 0)
        {
            return;
        }

        sb.Append("## ").AppendLine(title).AppendLine();
        foreach (var line in lines)
        {
            sb.AppendLine(line);
        }

        sb.AppendLine();
    }

    internal static string Entry(string name, string? meta, string body, string? disabledBookCode) =>
        $"- **{name}**"
        + (string.IsNullOrEmpty(meta) ? "" : $" ({meta})")
        + (disabledBookCode is null ? "" : $" _(from a disabled book: {disabledBookCode})_")
        + (string.IsNullOrEmpty(body) ? "" : $": {body}");

    /// <summary>`[½ ]Char[ + N% | − N%] = **T%**` -- the same shape the web stat block renders.</summary>
    internal static string Expression(string characteristic, bool halved, int bonus, int total) =>
        $"{(halved ? "½ " : "")}{characteristic}{BonusPart(bonus)} = **{total}%**";

    internal static string BonusPart(int bonus) => bonus switch
    {
        > 0 => $" + {bonus}%",
        < 0 => $" − {-bonus}%",
        _ => "",
    };

    /// <summary>A talent's result line: `Skill[ (condition)]: expression`, or for a characteristic
    /// `Char[ (condition)][ ± N%] = **T%**`.</summary>
    internal static string Line(TestLineDto l)
    {
        var condition = l.Condition is null ? "" : $" ({l.Condition})";
        return l.Skill is null
            ? $"{l.Characteristic}{condition}{BonusPart(l.Bonus)} = **{l.Total}%**"
            : $"{l.Skill}{condition}: {Expression(l.Characteristic, l.Halved, l.Bonus, l.Total)}";
    }

    internal static string Join(string separator, params string?[] parts) =>
        string.Join(separator, parts.Where(p => !string.IsNullOrEmpty(p)));
}
