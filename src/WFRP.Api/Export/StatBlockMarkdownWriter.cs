using System.Text;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Rules.Derived;
using static WFRP.Api.Export.MarkdownText;

namespace WFRP.Api.Export;

/// <summary>
/// Bestiary entry `export.md`, over the same <see cref="StatBlockDetailDto"/> the on-screen stat block
/// reads. Skill and talent bodies are opt-in; special rules, spells and lore spells are always full.
/// Weapons list quality names only, plus the weapon's own <c>Special</c> rule text.
/// </summary>
public static class StatBlockMarkdownWriter
{
    public static string Write(StatBlockDetailDto d, bool skillDescriptions, bool talentDescriptions)
    {
        var sb = new StringBuilder();
        sb.Append("# ").AppendLine(d.Name.ReplaceLineEndings(" ")).AppendLine();
        if (!string.IsNullOrEmpty(d.Description))
        {
            sb.AppendLine(d.Description).AppendLine();
        }

        var c = d.Characteristics;
        Table(sb, "Main Profile", ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"],
            [c.WS, c.BS, c.S, c.T, c.Ag, c.Int, c.WP, c.Fel], "%");
        Table(sb, "Secondary Profile", ["A", "W", "SB", "TB", "M", "Mag", "IP", "FP"],
            [c.A, c.W, c.SB, c.TB, c.M, c.Mag, c.IP, c.FP], "");

        Section(sb, "Skills", d.Skills.Select(s => Entry(
            SkillNames.SkillName(s.Name, s.Specialisation),
            s.EffectiveValue is int v ? Expression(s.Characteristic, false, s.Bonus, v) : s.Characteristic,
            skillDescriptions ? s.Description : "", null)));

        Section(sb, "Talents", d.Talents.Select(t => Entry(t.Name, null, talentDescriptions ? t.Description : "", null)
            + string.Concat(t.Lines.Select(l => $"\n  - {Line(l)}"))));

        Section(sb, "Special Rules", d.SpecialRules.Select(r => Entry(r.Name, null, r.Text, null)
            + string.Concat(r.Lines.Select(l => $"\n  - {Line(l)}"))));

        Section(sb, "Weapons", d.Weapons.Select(w =>
        {
            var skill = w.Class == "Melee" ? ("WS", c.WS) : w.Class == "Missile" ? ("BS", c.BS) : default;
            var attack = skill.Item1 is null ? null : $"{skill.Item1} {(skill.Item2 is int n ? $"{n}%" : "–")}";
            return Entry(w.DisplayName,
                Join(" · ", attack,
                    w.DamageFormula.Length > 0 ? $"Dmg {DamageText(w.Damage, w.DamageFormula)}" : null,
                    w.Range is null ? null : $"Range {w.Range}", w.Reload is null ? null : $"Reload {w.Reload}",
                    w.Qualities.Count > 0 ? string.Join(", ", w.Qualities.Select(q => q.Name)) : null),
                w.SpecialRule is null ? "" : $"Special: {w.SpecialRule}", null);
        }));

        Section(sb, "Armour", d.Armour.Select(a => Entry(a.ArmourText,
            $"Head {a.APHead} · Arms {a.APArms} · Body {a.APBody} · Legs {a.APLegs}", "", null)));

        Section(sb, "Spells", d.Spells.Select(s => Spell(s)));
        Section(sb, "Lores", d.Lores.Select(l => Entry(l.Name, null, "", null)
            + string.Concat(l.Spells.Select(s => "\n  " + Spell(s)))));

        Section(sb, "Trappings", d.Trappings.Select(t => Entry(
            t.Quantity is int q && q > 1 ? $"{t.Text} ×{q}" : t.Text, null, "", null)));

        return sb.ToString().ReplaceLineEndings("\n");
    }

    internal static string Spell(StatBlockSpellDto s, bool plain = false) => Entry(s.Name,
        Join(" · ", $"CN {s.CastingNumber}", $"Casting time {s.CastingTime}",
            s.Range is null ? null : $"Range {s.Range}", s.Target is null ? null : $"Target {s.Target}",
            s.Duration is null ? null : $"Duration {s.Duration}",
            s.Ingredient is null ? null : $"Ingredient {s.Ingredient}" + (s.IngredientBonus is int b ? $" (+{b})" : "")),
        s.Description, null, plain);
}
