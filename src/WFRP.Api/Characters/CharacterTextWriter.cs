using System.Text;
using WFRP.Rules.Derived;
using WFRP.Api.Endpoints.Rules.Dtos;
using static WFRP.Api.Export.MarkdownText;

namespace WFRP.Api.Characters;

/// <summary>
/// `export.txt`: the same walk, section order and omissions as <see cref="CharacterMarkdownWriter"/>
/// with no markup -- the name uppercased on its own line, section titles over a blank line, profile
/// tables as space-padded columns. Only the non-markup helpers of <c>MarkdownText</c> are reused.
/// </summary>
public static class CharacterTextWriter
{
    public static string Write(CharacterStatBlockDto d)
    {
        var sb = new StringBuilder();
        sb.AppendLine(d.Name.ReplaceLineEndings(" ").ToUpperInvariant()).AppendLine();

        var c = d.Characteristics;
        Columns(sb, "Main Profile", ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"],
            [c.WS, c.BS, c.S, c.T, c.Ag, c.Int, c.WP, c.Fel], "%");
        Columns(sb, "Secondary Profile", ["A", "W", "SB", "TB", "M", "Mag", "IP", "FP"],
            [c.A, c.W, c.SB, c.TB, c.M, c.Mag, c.IP, c.FP], "");

        Block(sb, "Skills", d.Skills.Select(s => Item(
            SkillNames.SkillName(s.Name, s.Specialisation),
            s.EffectiveValue is int v ? Expression(s.Characteristic, false, s.Bonus, v) : s.Characteristic,
            s.Description, s.DisabledBookCode)));

        Block(sb, "Talents", d.Talents.Select(t => Item(
            t.Times > 1 ? $"{t.Name} ×{t.Times}" : t.Name, null, t.Description, t.DisabledBookCode)
            + string.Concat(t.Lines.Select(l => $"\n    {Result(l)}"))));

        Block(sb, "Special Rules", d.SpecialRules.Select(r => Item(r.Name, null, r.Text, null)
            + string.Concat(r.Lines.Select(l => $"\n    {Result(l)}"))));

        Block(sb, "Armour", d.Armour.Select(a => Item(
            WithCraftsmanship(a.Name, a.Craftsmanship), null,
            Join(". ", a.Type, a.LocationsCovered.Length > 0 ? $"Covers {a.LocationsCovered}" : null,
                a.ArmourPoints is int ap ? $"Armour Points {ap}" : null),
            a.DisabledBookCode)));

        Block(sb, "Weapons", d.Weapons.Select(w => Item(
            WithCraftsmanship(w.Name, w.Craftsmanship),
            Join(" · ", w.DamageFormula.Length > 0 ? $"Dmg {DamageText(w.Damage, w.DamageFormula)}" : null,
                w.Range is null ? null : $"Range {w.Range}", w.Reload is null ? null : $"Reload {w.Reload}"),
            Join(" ", w.Qualities.Select(q => $"{q.Name}: {(q.Slug == "special" && w.SpecialRule is not null ? w.SpecialRule : q.Description)}").ToArray()), w.DisabledBookCode)));

        Block(sb, "Spells", d.Spells.Select(s => Item(
            s.Name,
            Join(" · ", s.CastingNumber is int cn ? $"CN {cn}" : null,
                s.CastingTime is null ? null : $"Casting time {s.CastingTime}",
                s.Range is null ? null : $"Range {s.Range}", s.Target is null ? null : $"Target {s.Target}",
                s.Duration is null ? null : $"Duration {s.Duration}",
                s.Ingredient is null ? null : $"Ingredient {s.Ingredient}" + (s.IngredientBonus is int b ? $" (+{b})" : "")),
            s.Description, s.DisabledBookCode)));

        Block(sb, "Lores", d.Lores.Select(l => Item(l.Name, null, "", null)
            + string.Concat(l.Spells.Select(s => "\n    " + Item(s.Name,
                Join(" · ", $"CN {s.CastingNumber}", $"Casting time {s.CastingTime}",
                    s.Range is null ? null : $"Range {s.Range}", s.Target is null ? null : $"Target {s.Target}",
                    s.Duration is null ? null : $"Duration {s.Duration}",
                    s.Ingredient is null ? null : $"Ingredient {s.Ingredient}" + (s.IngredientBonus is int b ? $" (+{b})" : "")),
                s.Description, null)))));

        Block(sb, "Insanities", d.Insanities.Select(i => Item(
            i.Name, i.GainedFrom is null ? null : $"Gained from: {i.GainedFrom}", i.Description, i.DisabledBookCode)));

        Block(sb, "Injuries", d.Injuries.Select(i => Item(
            i.Name, $"Location: {i.Location}", i.Description, i.DisabledBookCode)));

        Block(sb, "Trappings", d.Trappings.Select(t => Item($"{t.Name} ×{t.Quantity}", null, "", t.DisabledBookCode)));

        sb.Append("Money: ").Append($"{d.Money.Gc} gc, {d.Money.S} s, {d.Money.P} p").AppendLine();
        return sb.ToString().ReplaceLineEndings("\n"); // deterministic across hosts
    }

    private static void Columns(StringBuilder sb, string title, string[] labels, int?[] values, string suffix)
    {
        var cells = values.Select(v => v is int n ? $"{n}{suffix}" : "–").ToArray();
        var widths = labels.Select((l, i) => Math.Max(l.Length, cells[i].Length)).ToArray();
        sb.AppendLine(title).AppendLine();
        sb.AppendLine(string.Join("  ", labels.Select((l, i) => l.PadRight(widths[i]))).TrimEnd());
        sb.AppendLine(string.Join("  ", cells.Select((v, i) => v.PadRight(widths[i]))).TrimEnd()).AppendLine();
    }

    private static void Block(StringBuilder sb, string title, IEnumerable<string> entries)
    {
        var lines = entries.ToList();
        if (lines.Count == 0)
        {
            return;
        }

        sb.AppendLine(title).AppendLine();
        foreach (var line in lines)
        {
            sb.AppendLine(line);
        }

        sb.AppendLine();
    }

    private static string Item(string name, string? meta, string body, string? disabledBookCode) =>
        name
        + (string.IsNullOrEmpty(meta) ? "" : $" ({meta})")
        + (disabledBookCode is null ? "" : $" (from a disabled book: {disabledBookCode})")
        + (string.IsNullOrEmpty(body) ? "" : $": {body}");

    private static string Expression(string characteristic, bool halved, int bonus, int total) =>
        $"{(halved ? "½ " : "")}{characteristic}{BonusPart(bonus)} = {total}%";

    private static string Result(TestLineDto l)
    {
        var condition = l.Condition is null ? "" : $" ({l.Condition})";
        return l.Skill is null
            ? $"{l.Characteristic}{condition}{BonusPart(l.Bonus)} = {l.Total}%"
            : $"{l.Skill}{condition}: {Expression(l.Characteristic, l.Halved, l.Bonus, l.Total)}";
    }

    private static string WithCraftsmanship(string name, string craftsmanship) =>
        craftsmanship == "Common" ? name : $"{name} ({craftsmanship})";
}
