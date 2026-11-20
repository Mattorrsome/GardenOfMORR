using System.Text;
using WFRP.Rules.Derived;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Export;
using static WFRP.Api.Export.MarkdownText;

namespace WFRP.Api.Characters;

/// <summary>
/// `export.md` and `export.txt`: one C# walk over <see cref="CharacterStatBlockDto"/> -- the same
/// projection the on-screen stat block reads -- so neither touches Chromium and both still work when
/// the PDF renderer cannot. Every disclosure body is written inline (there is nothing to expand), and
/// an absent characteristic is an en dash, never <c>0</c>. Empty sections are omitted, like the stat
/// block's own <c>LabelRow</c>. <c>plain</c> (the text export) drops all markup: the name uppercased on
/// its own line, section titles without <c>##</c>, profile tables as space-padded columns, no bold.
/// </summary>
public static class CharacterMarkdownWriter
{
    public static string Write(CharacterStatBlockDto d, bool plain = false)
    {
        var sb = new StringBuilder();
        var name = d.Name.ReplaceLineEndings(" ");
        sb.AppendLine(plain ? name.ToUpperInvariant() : $"# {name}").AppendLine();
        if (d.Career is not null)
        {
            sb.AppendLine(plain ? $"Career: {d.Career}" : $"**Career:** {d.Career}").AppendLine();
        }

        var c = d.Characteristics;
        Action<StringBuilder, string, string[], int?[], string> table = plain ? Columns : Table;
        table(sb, "Main Profile", ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"],
            [c.WS, c.BS, c.S, c.T, c.Ag, c.Int, c.WP, c.Fel], "%");
        table(sb, "Secondary Profile", ["A", "W", "SB", "TB", "M", "Mag", "IP", "FP"],
            [c.A, c.W, c.SB, c.TB, c.M, c.Mag, c.IP, c.FP], "");

        void Section(string title, IEnumerable<string> entries) => MarkdownText.Section(sb, title, entries, plain);
        string Entry(string entryName, string? meta, string body, string? disabledBookCode) =>
            MarkdownText.Entry(entryName, meta, body, disabledBookCode, plain);
        var linePrefix = plain ? "\n    " : "\n  - ";
        var spellPrefix = plain ? "\n    " : "\n  ";

        Section("Skills", d.Skills.Select(s => Entry(
            SkillNames.SkillName(s.Name, s.Specialisation),
            s.EffectiveValue is int v ? Expression(s.Characteristic, false, s.Bonus, v, plain) : s.Characteristic,
            s.Description, s.DisabledBookCode)));

        Section("Talents", d.Talents.Select(t => Entry(
            t.Times > 1 ? $"{t.Name} ×{t.Times}" : t.Name, null, t.Description, t.DisabledBookCode)
            + string.Concat(t.Lines.Select(l => linePrefix + Line(l, plain)))));

        // A bestiary NPC's own rules and lores, read from its entry (character.v3 `statBlockSlug`).
        Section("Special Rules", d.SpecialRules.Select(r => Entry(r.Name, null, r.Text, null)
            + string.Concat(r.Lines.Select(l => linePrefix + Line(l, plain)))));

        Section("Armour", d.Armour.Select(a => Entry(
            WithCraftsmanship(a.Name, a.Craftsmanship), null,
            Join(". ", a.Type, a.LocationsCovered.Length > 0 ? $"Covers {a.LocationsCovered}" : null,
                a.ArmourPoints is int ap ? $"Armour Points {ap}" : null),
            a.DisabledBookCode)));

        Section("Weapons", d.Weapons.Select(w => Entry(
            WithCraftsmanship(w.Name, w.Craftsmanship),
            Join(" · ", w.DamageFormula.Length > 0 ? $"Dmg {DamageText(w.Damage, w.DamageFormula)}" : null,
                w.Range is null ? null : $"Range {w.Range}", w.Reload is null ? null : $"Reload {w.Reload}"),
            Join(" ", w.Qualities.Select(q => $"{q.Name}: {(q.Slug == "special" && w.SpecialRule is not null ? w.SpecialRule : q.Description)}").ToArray()), w.DisabledBookCode)));

        Section("Spells", d.Spells.Select(s => Entry(
            s.Name,
            Join(" · ", s.CastingNumber is int cn ? $"CN {cn}" : null,
                s.CastingTime is null ? null : $"Casting time {s.CastingTime}",
                s.Range is null ? null : $"Range {s.Range}", s.Target is null ? null : $"Target {s.Target}",
                s.Duration is null ? null : $"Duration {s.Duration}",
                s.Ingredient is null ? null : $"Ingredient {s.Ingredient}" + (s.IngredientBonus is int b ? $" (+{b})" : "")),
            s.Description, s.DisabledBookCode)));

        Section("Lores", d.Lores.Select(l => Entry(l.Name, null, "", null)
            + string.Concat(l.Spells.Select(s => spellPrefix + StatBlockMarkdownWriter.Spell(s, plain)))));

        Section("Insanities", d.Insanities.Select(i => Entry(
            i.Name, i.GainedFrom is null ? null : $"Gained from: {i.GainedFrom}", i.Description, i.DisabledBookCode)));

        Section("Injuries", d.Injuries.Select(i => Entry(
            i.Name, $"Location: {i.Location}", i.Description, i.DisabledBookCode)));

        Section("Trappings", d.Trappings.Select(t => Entry($"{t.Name} ×{t.Quantity}", null, "", t.DisabledBookCode)));

        sb.Append(plain ? "Money: " : "**Money:** ").Append($"{d.Money.Gc} gc, {d.Money.S} s, {d.Money.P} p").AppendLine();
        return sb.ToString().ReplaceLineEndings("\n"); // deterministic across hosts (AppendLine uses Environment.NewLine)
    }

    /// <summary>`Name` or `Name (Craftsmanship)` -- Common is the unmarked default.</summary>
    private static string WithCraftsmanship(string name, string craftsmanship) =>
        craftsmanship == "Common" ? name : $"{name} ({craftsmanship})";
}
