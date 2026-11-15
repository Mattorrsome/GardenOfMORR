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

    /// <summary>The text export's table: space-padded columns, no pipes.</summary>
    internal static void Columns(StringBuilder sb, string title, string[] labels, int?[] values, string suffix)
    {
        var cells = values.Select(v => v is int n ? $"{n}{suffix}" : "–").ToArray();
        var widths = labels.Select((l, i) => Math.Max(l.Length, cells[i].Length)).ToArray();
        sb.AppendLine(title).AppendLine();
        sb.AppendLine(string.Join("  ", labels.Select((l, i) => l.PadRight(widths[i]))).TrimEnd());
        sb.AppendLine(string.Join("  ", cells.Select((v, i) => v.PadRight(widths[i]))).TrimEnd()).AppendLine();
    }

    /// <summary>A titled list, omitted when empty; <paramref name="plain"/> drops the `## `.</summary>
    internal static void Section(StringBuilder sb, string title, IEnumerable<string> entries, bool plain = false)
    {
        var lines = entries.ToList();
        if (lines.Count == 0)
        {
            return;
        }

        sb.Append(plain ? "" : "## ").AppendLine(title).AppendLine();
        foreach (var line in lines)
        {
            sb.AppendLine(line);
        }

        sb.AppendLine();
    }

    internal static string Entry(string name, string? meta, string body, string? disabledBookCode, bool plain = false) =>
        (plain ? name : $"- **{name}**")
        + (string.IsNullOrEmpty(meta) ? "" : $" ({meta})")
        + (disabledBookCode is null ? "" : plain ? $" (from a disabled book: {disabledBookCode})" : $" _(from a disabled book: {disabledBookCode})_")
        + (string.IsNullOrEmpty(body) ? "" : $": {body}");

    /// <summary>`[½ ]Char[ + N% | − N%] = **T%**` -- the same shape the web stat block renders.</summary>
    internal static string Expression(string characteristic, bool halved, int bonus, int total, bool plain = false) =>
        $"{(halved ? "½ " : "")}{characteristic}{BonusPart(bonus)} = {Total(total, plain)}";

    private static string Total(int total, bool plain) => plain ? $"{total}%" : $"**{total}%**";

    internal static string BonusPart(int bonus) => bonus switch
    {
        > 0 => $" + {bonus}%",
        < 0 => $" − {-bonus}%",
        _ => "",
    };

    /// <summary>A talent's result line: `Skill[ (condition)]: expression`, or for a characteristic
    /// `Char[ (condition)][ ± N%] = **T%**`.</summary>
    internal static string Line(TestLineDto l, bool plain = false)
    {
        var condition = l.Condition is null ? "" : $" ({l.Condition})";
        return l.Skill is null
            ? $"{l.Characteristic}{condition}{BonusPart(l.Bonus)} = {Total(l.Total, plain)}"
            : $"{l.Skill}{condition}: {Expression(l.Characteristic, l.Halved, l.Bonus, l.Total, plain)}";
    }

    internal static string Join(string separator, params string?[] parts) =>
        string.Join(separator, parts.Where(p => !string.IsNullOrEmpty(p)));
}
