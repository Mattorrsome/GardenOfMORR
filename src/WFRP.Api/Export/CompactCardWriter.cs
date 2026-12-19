using System.Text;
using static WFRP.Api.Export.MarkdownText;

namespace WFRP.Api.Export;

/// <summary>
/// `export.md` and `export.txt` for a <see cref="CompactCard"/>: name, identity, profile table, then one
/// prose row per non-empty section. Markdown bolds skill totals and a weapon's WS/BS and Dmg values (profile
/// values stay plain); <c>plain</c> drops all markup (name uppercased, profile as padded columns, no bold).
/// An absent characteristic is an en dash. With a description tick on, that section lists one entry per line
/// with its description; off, one comma-joined line. Skills are never described; special rules always are.
/// </summary>
public static class CompactCardWriter
{
    public static string Write(CompactCard card, ExportDescriptions show, bool plain)
    {
        var sb = new StringBuilder();
        var name = card.Name.ReplaceLineEndings(" ");
        sb.Append(plain ? name.ToUpperInvariant() : $"# {name}").Append("\n\n");
        if (card.Identity is not null)
        {
            sb.Append(plain ? card.Identity : $"*{card.Identity}*").Append("\n\n");
        }

        var c = card.Profile;
        Table(sb, plain, ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"], [c.WS, c.BS, c.S, c.T, c.Ag, c.Int, c.WP, c.Fel]);
        Table(sb, plain, ["A", "W", "SB", "TB", "M", "Mag", "IP", "FP"], [c.A, c.W, c.SB, c.TB, c.M, c.Mag, c.IP, c.FP]);
        if (card.Fate is int fate)
        {
            sb.Append($"Fate {fate}\n\n");
        }


        string Bold(object value) => plain ? $"{value}" : $"**{value}**";
        void Row(string label, string text) => sb.Append(plain ? $"{label}: " : $"**{label}:** ").Append(text).Append("\n\n");
        void Names(string label, IEnumerable<string> items)
        {
            var list = items.ToList();
            if (list.Count > 0)
            {
                Row(label, string.Join(", ", list));
            }
        }

        // `describe` off: one comma-joined line; on: a list, each entry followed by its description.
        void Entries(string label, IReadOnlyList<CardEntry> entries, bool describe)
        {
            if (entries.Count == 0)
            {
                return;
            }

            if (!describe)
            {
                Names(label, entries.Select(e => e.Name));
                return;
            }

            sb.Append(plain ? $"{label}:" : $"**{label}:**").Append('\n');
            foreach (var e in entries)
            {
                sb.Append(plain ? "  " : "- ").Append(Join(": ", e.Name, e.Description)).Append('\n');
            }

            sb.Append('\n');
        }

        Names("Skills", card.Skills.Select(s => s.Total is int t ? $"{s.Name} {Bold(t)}" : s.Name));
        Entries("Talents", card.Talents, show.Talents);
        Entries("Special Rules", card.SpecialRules, true);
        Weapons(sb, card.Weapons, show.Qualities, plain, Bold);
        if (card.Armour.Count > 0 || card.ArmourPoints is not null)
        {
            Row("Armour", Join(" · ", string.Join(", ", card.Armour), card.ArmourPoints));
        }

        Entries("Spells", card.Spells, show.Spells);
        Names("Insanities", card.Insanities);
        Names("Injuries", card.Injuries);
        Names("Trappings", card.Trappings);
        if (card.Money is not null)
        {
            Row("Money", card.Money);
        }

        return sb.ToString().TrimEnd('\n') + "\n";
    }

    private static void Weapons(StringBuilder sb, IReadOnlyList<CardWeapon> weapons, bool describe, bool plain, Func<object, string> bold)
    {
        if (weapons.Count == 0)
        {
            return;
        }

        string Line(CardWeapon w)
        {
            var cut = w.Attack?.LastIndexOf(' ') + 1 ?? 0;
            var attack = w.Attack is null ? null : w.Attack[..cut] + (w.Attack[cut..] == "–" ? "–" : bold(w.Attack[cut..]));
            var stats = Join(", ", attack, w.Damage is null ? null : $"Dmg {bold(w.Damage)}", w.Range, w.Reload);
            var qualities = string.Join(", ", w.Qualities.Select(q => q.Name));
            var inner = Join("; ", stats, qualities);
            return inner.Length > 0 ? $"{w.Name} ({inner})" : w.Name;
        }

        if (!describe)
        {
            sb.Append(plain ? "Weapons: " : "**Weapons:** ").Append(string.Join(", ", weapons.Select(Line))).Append("\n\n");
            return;
        }

        sb.Append(plain ? "Weapons:" : "**Weapons:**").Append('\n');
        foreach (var w in weapons)
        {
            sb.Append(plain ? "  " : "- ").Append(Line(w)).Append('\n');
            foreach (var q in w.Qualities)
            {
                sb.Append(plain ? "    " : "  - ").Append(Join(": ", q.Name, q.Description)).Append('\n');
            }
        }

        sb.Append('\n');
    }

    private static void Table(StringBuilder sb, bool plain, string[] labels, int?[] values)
    {
        var cells = values.Select(v => v is int n ? $"{n}" : "–").ToArray();
        if (!plain)
        {
            sb.Append("| ").AppendJoin(" | ", labels).Append(" |\n|").Append(string.Concat(labels.Select(_ => " --- |")))
                .Append("\n| ").AppendJoin(" | ", cells).Append(" |\n\n");
            return;
        }

        var widths = labels.Select((l, i) => Math.Max(l.Length, cells[i].Length)).ToArray();
        sb.Append(string.Join("  ", labels.Select((l, i) => l.PadRight(widths[i]))).TrimEnd()).Append('\n')
            .Append(string.Join("  ", cells.Select((v, i) => v.PadRight(widths[i]))).TrimEnd()).Append("\n\n");
    }
}
