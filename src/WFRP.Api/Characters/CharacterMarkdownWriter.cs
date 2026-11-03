using System.Text;
using WFRP.Rules.Derived;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Export;

namespace WFRP.Api.Characters;

/// <summary>
/// `export.md`: a C# writer over <see cref="CharacterStatBlockDto"/> -- the same projection the
/// on-screen stat block reads -- so it never touches Chromium and still works when the PDF
/// renderer cannot. Every disclosure body is written inline (there is nothing to expand), and an
/// absent characteristic is an en dash, never <c>0</c>. Empty sections are omitted, like the
/// stat block's own <c>LabelRow</c>.
/// </summary>
public static class CharacterMarkdownWriter
{
    public static string Write(CharacterStatBlockDto d)
    {
        var sb = new StringBuilder();
        sb.Append("# ").AppendLine(d.Name.ReplaceLineEndings(" ")).AppendLine();

        var c = d.Characteristics;
        Table(sb, "Main Profile", ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"],
            [c.WS, c.BS, c.S, c.T, c.Ag, c.Int, c.WP, c.Fel], "%");
        Table(sb, "Secondary Profile", ["A", "W", "SB", "TB", "M", "Mag", "IP", "FP"],
            [c.A, c.W, c.SB, c.TB, c.M, c.Mag, c.IP, c.FP], "");

        Section(sb, "Skills", d.Skills.Select(s => Entry(
            SkillNames.SkillName(s.Name, s.Specialisation),
            s.EffectiveValue is int v ? Expression(s.Characteristic, false, s.Bonus, v) : s.Characteristic,
            s.Description, s.DisabledBookCode)));

        Section(sb, "Talents", d.Talents.Select(t => Entry(
            t.Times > 1 ? $"{t.Name} ×{t.Times}" : t.Name, null, t.Description, t.DisabledBookCode)
            + string.Concat(t.Lines.Select(l => $"\n  - {Line(l)}"))));

        Section(sb, "Armour", d.Armour.Select(a => Entry(
            WithCraftsmanship(a.Name, a.Craftsmanship), null,
            Join(". ", a.Type, a.LocationsCovered.Length > 0 ? $"Covers {a.LocationsCovered}" : null,
                a.ArmourPoints is int ap ? $"Armour Points {ap}" : null),
            a.DisabledBookCode)));

        Section(sb, "Weapons", d.Weapons.Select(w => Entry(
            WithCraftsmanship(w.Name, w.Craftsmanship),
            Join(" · ", w.DamageFormula.Length > 0 ? $"Dmg {MarkdownText.DamageText(w.Damage, w.DamageFormula)}" : null,
                w.Range is null ? null : $"Range {w.Range}", w.Reload is null ? null : $"Reload {w.Reload}"),
            Join(" ", w.Qualities.Select(q => $"{q.Name}: {(q.Slug == "special" && w.SpecialRule is not null ? w.SpecialRule : q.Description)}").ToArray()), w.DisabledBookCode)));

        Section(sb, "Spells", d.Spells.Select(s => Entry(
            s.Name,
            Join(" · ", s.CastingNumber is int cn ? $"CN {cn}" : null,
                s.CastingTime is null ? null : $"Casting time {s.CastingTime}",
                s.Range is null ? null : $"Range {s.Range}", s.Target is null ? null : $"Target {s.Target}",
                s.Duration is null ? null : $"Duration {s.Duration}",
                s.Ingredient is null ? null : $"Ingredient {s.Ingredient}" + (s.IngredientBonus is int b ? $" (+{b})" : "")),
            s.Description, s.DisabledBookCode)));

        Section(sb, "Insanities", d.Insanities.Select(i => Entry(
            i.Name, i.GainedFrom is null ? null : $"Gained from: {i.GainedFrom}", i.Description, i.DisabledBookCode)));

        Section(sb, "Injuries", d.Injuries.Select(i => Entry(
            i.Name, $"Location: {i.Location}", i.Description, i.DisabledBookCode)));

        Section(sb, "Trappings", d.Trappings.Select(t => Entry($"{t.Name} ×{t.Quantity}", null, "", t.DisabledBookCode)));

        sb.Append("**Money:** ").Append($"{d.Money.Gc} gc, {d.Money.S} s, {d.Money.P} p").AppendLine();
        return sb.ToString().ReplaceLineEndings("\n"); // deterministic across hosts (AppendLine uses Environment.NewLine)
    }

    private static void Table(StringBuilder sb, string title, string[] labels, int?[] values, string suffix)
    {
        sb.Append("## ").AppendLine(title).AppendLine();
        sb.Append("| ").AppendJoin(" | ", labels).AppendLine(" |");
        sb.Append("|").Append(string.Concat(labels.Select(_ => " --- |"))).AppendLine();
        sb.Append("| ").AppendJoin(" | ", values.Select(v => v is int n ? $"{n}{suffix}" : "–")).AppendLine(" |").AppendLine();
    }

    private static void Section(StringBuilder sb, string title, IEnumerable<string> entries)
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

    private static string Entry(string name, string? meta, string body, string? disabledBookCode) =>
        $"- **{name}**"
        + (string.IsNullOrEmpty(meta) ? "" : $" ({meta})")
        + (disabledBookCode is null ? "" : $" _(from a disabled book: {disabledBookCode})_")
        + (string.IsNullOrEmpty(body) ? "" : $": {body}");

    /// <summary>`[½ ]Char[ + N% | − N%] = **T%**` -- the same shape the web stat block renders.</summary>
    private static string Expression(string characteristic, bool halved, int bonus, int total) =>
        $"{(halved ? "½ " : "")}{characteristic}{BonusPart(bonus)} = **{total}%**";

    private static string BonusPart(int bonus) => bonus switch
    {
        > 0 => $" + {bonus}%",
        < 0 => $" − {-bonus}%",
        _ => "",
    };

    /// <summary>A talent's result line: `Skill[ (condition)]: expression`, or for a characteristic
    /// `Char[ (condition)][ ± N%] = **T%**`.</summary>
    private static string Line(TestLineDto l)
    {
        var condition = l.Condition is null ? "" : $" ({l.Condition})";
        return l.Skill is null
            ? $"{l.Characteristic}{condition}{BonusPart(l.Bonus)} = **{l.Total}%**"
            : $"{l.Skill}{condition}: {Expression(l.Characteristic, l.Halved, l.Bonus, l.Total)}";
    }

    /// <summary>`Name` or `Name (Craftsmanship)` -- Common is the unmarked default.</summary>
    private static string WithCraftsmanship(string name, string craftsmanship) =>
        craftsmanship == "Common" ? name : $"{name} ({craftsmanship})";

    private static string Join(string separator, params string?[] parts) =>
        string.Join(separator, parts.Where(p => !string.IsNullOrEmpty(p)));
}
