using System.Text.Json;
using System.Text.Json.Nodes;
using WFRP.Api.Characters;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Rules.Combat;
using WFRP.Rules.Derived;
using static WFRP.Api.Export.MarkdownText;

namespace WFRP.Api.Export;

/// <summary>Which descriptions an export includes. Skills are never described; special rules always are.</summary>
public sealed record ExportDescriptions(bool Talents, bool Qualities, bool Spells);

public sealed record CardSkill(string Name, int? Total);

public sealed record CardEntry(string Name, string? Description);

/// <summary><c>Attack</c> is the plain characteristic ("WS 41"); the writer bolds its value.</summary>
public sealed record CardWeapon(
    string Name, string? Attack, string? Damage, string? Range, string? Reload, IReadOnlyList<CardEntry> Qualities);

/// <summary>
/// The one shape the Markdown and text exports (and, later, the PNG card) are written from: a flat
/// copy of what a character's or bestiary entry's projection already holds, as display strings.
/// Assembled here, never calculated (AD-13) -- armour totals come from <c>WFRP.Rules</c>.
/// </summary>
public sealed record CompactCard(
    string Name, string? Identity, CharacteristicsDto Profile,
    IReadOnlyList<CardSkill> Skills, IReadOnlyList<CardEntry> Talents, IReadOnlyList<CardEntry> SpecialRules,
    IReadOnlyList<CardWeapon> Weapons, IReadOnlyList<string> Armour, string? ArmourPoints,
    IReadOnlyList<CardEntry> Spells, IReadOnlyList<string> Insanities, IReadOnlyList<string> Injuries,
    IReadOnlyList<string> Trappings, string? Money)
{
    /// <summary>Current Fate (saved <c>state.fate</c>, lowered by Burn Fate); the profile FP stays the base. Null for NPCs/creatures.</summary>
    public int? Fate { get; init; }

    /// <summary>Saved character's <c>state.fate</c>, read as stored (projection, not a calculation).</summary>
    public static int? CurrentFate(JsonObject document) =>
        document["state"]?["fate"] is JsonValue v && v.TryGetValue<int>(out var f) ? f : null;

    public static CompactCard From(CharacterStatBlockDto d)
    {
        var armour = d.Armour.Select(a => a.Craftsmanship == "Common" ? a.Name : $"{a.Name} ({a.Craftsmanship})").Distinct().ToList();
        return new(
            d.Name, d.Identity, d.Characteristics,
            [.. d.Skills.Select(s => new CardSkill(SkillNames.SkillName(s.Name, s.Specialisation), s.EffectiveValue))],
            [.. d.Talents.Select(t => new CardEntry(t.Times > 1 ? $"{t.Name} ×{t.Times}" : t.Name, t.Description))],
            [.. d.SpecialRules.Select(r => new CardEntry(r.Name, r.Text))],
            [.. d.Weapons.Select(w => Weapon(
                w.Craftsmanship == "Common" ? w.Name : $"{w.Name} ({w.Craftsmanship})", w.Class, d.Characteristics,
                w.Damage, w.DamageFormula, w.Range, w.Reload, w.Qualities, w.SpecialRule))],
            armour, CharacterStatBlockProjection.ArmourPointsLine(d.Armour),
            [.. d.Spells.Select(s => new CardEntry(s.CastingNumber is int cn ? $"{s.Name} (CN {cn})" : s.Name, s.Description)),
             .. d.Lores.SelectMany(l => l.Spells).Select(LoreSpell)],
            [.. d.Insanities.Select(i => i.Name)], [.. d.Injuries.Select(i => i.Name)],
            [.. d.Trappings.Select(t => t.Quantity > 1 ? $"{t.Name} ×{t.Quantity}" : t.Name)],
            $"{d.Money.Gc} gc, {d.Money.S} s, {d.Money.P} p")
        {
            Fate = d.Fate,
        };
    }

    public static CompactCard From(StatBlockDetailDto d) => new(
        d.Name, CharacterStatBlockProjection.BestiaryIdentity(d.Race, d.Career), d.Characteristics,
        [.. d.Skills.Select(s => new CardSkill(SkillNames.SkillName(s.Name, s.Specialisation), s.EffectiveValue))],
        [.. d.Talents.Select(t => new CardEntry(t.Name, t.Description))],
        [.. d.SpecialRules.Select(r => new CardEntry(r.Name, r.Text))],
        [.. d.Weapons.Select(w => Weapon(
            w.DisplayName, w.Class, d.Characteristics, w.Damage, w.DamageFormula, w.Range, w.Reload, w.Qualities, w.SpecialRule))],
        [.. d.Armour.Select(a => a.ArmourText).Distinct()],
        d.Armour.Count == 0 ? null : CharacterStatBlockProjection.ArmourPointsFromPieces([.. d.Armour.Select(a => new LocationArmour(a.APHead, a.APArms, a.APBody, a.APLegs))]),
        [.. d.Spells.Concat(d.Lores.SelectMany(l => l.Spells)).Select(LoreSpell)],
        [], [],
        [.. d.Trappings.Select(t => t.Quantity is int q && q > 1 ? $"{t.Text} ×{q}" : t.Text)],
        null);

    private static CardEntry LoreSpell(StatBlockSpellDto s) => new($"{s.Name} (CN {s.CastingNumber})", s.Description);

    private static CardWeapon Weapon(
        string name, string weaponClass, CharacteristicsDto c, int? damage, string formula, string? range, string? reload,
        IReadOnlyList<WeaponQualityDto> qualities, string? specialRule)
    {
        var (label, value) = weaponClass switch { "Melee" => ("WS", c.WS), "Missile" => ("BS", c.BS), _ => default };
        return new(name, label is null ? null : $"{label} {(value is int n ? n : "–")}",
            damage is int dmg ? dmg.ToString() : formula.Length > 0 ? DamageText(null, formula) : null, range, reload,
            [.. qualities.Select(q => new CardEntry(q.Name, q.Slug == "special" && specialRule is not null ? specialRule : q.Description))]);
    }
}
