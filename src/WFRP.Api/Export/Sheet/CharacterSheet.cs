using System.Text.Json;
using System.Text.Json.Nodes;
using WFRP.Api.Characters;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Rules.Advancement;
using WFRP.Rules.Combat;
using WFRP.Rules.Derived;

namespace WFRP.Api.Export.Sheet;

public sealed record SheetProfileColumn(int? Starting, string? Advance, int? Current, int BoxesTicked);

public sealed record SheetSkill(
    string Name, string Characteristic, bool Basic, bool OnSheet, int? Total, bool Plus10, bool Plus20, string RelatedTalents);

public sealed record SheetTalent(string Name, string Description);

public sealed record SheetTrapping(string Item, int? Enc);

public sealed record SheetWeapon(string Name, string Group, string Damage, string? Range, string? Reload, string Qualities);

public sealed record SheetArmour(string Type, string Locations, int? Enc, int? Ap);

public sealed record SheetArmourPoints(int Head, int RightArm, int LeftArm, int Body, int RightLeg, int LeftLeg);

public sealed record SheetCombatScores(int? WS, int? BS, int? Ag, int? SB, int? TB, int? FP);

public sealed record SheetSpell(string Name, int? Cn, string? CastingTime, string? Ingredients, string Description);

/// <summary>Every value that goes into a box of the printed character sheet. Assembled here, never
/// calculated (AD-13): rules come from <c>WFRP.Rules</c>; the only arithmetic is summing encumbrance.</summary>
public sealed record CharacterSheet(
    string Name, string Race, string Gender, string CareerPath, string Experience,
    IReadOnlyDictionary<string, SheetProfileColumn> Profile,
    IReadOnlyList<SheetTalent> Talents, IReadOnlyList<SheetSkill> Skills, IReadOnlyList<SheetTrapping> Trappings,
    int? MaxEnc, int TotalEnc, IReadOnlyList<SheetWeapon> Weapons, IReadOnlyList<SheetArmour> Armour,
    SheetArmourPoints ArmourPoints, string? DodgeBlow, MovementRates? Movement, int? Wounds,
    SheetCombatScores Combat, CharacterMoneyDto Money, IReadOnlyList<SheetSpell> Spells)
{
    /// <summary>Current Fate (saved <c>state.fate</c>); null when none is saved. Profile FP is the base, in <c>Combat</c>.</summary>
    public int? Fate { get; init; }
}

public static class CharacterSheetProjection
{
    // The two skill lists printed on page 1, in printed order (the sheet prints "Chanelling").
    public static readonly string[] BasicOnSheet =
    [
        "Animal Care", "Charm", "Command", "Concealment", "Consume Alcohol", "Disguise", "Drive", "Evaluate", "Gamble",
        "Gossip", "Haggle", "Intimidate", "Outdoor Survival", "Perception", "Ride", "Row", "Scale Sheer Surface", "Search",
        "Silent Move", "Swim",
    ];

    public static readonly string[] AdvancedOnSheet =
    [
        "Animal Training", "Blather", "Channelling", "Charm Animal", "Dodge Blow", "Follow Trail", "Heal", "Hypnotism",
        "Lip Reading", "Magical Sense", "Navigation", "Pick Lock", "Prepare Poison", "Read/Write", "Sail", "Set Trap",
        "Shadowing", "Sleight of Hand", "Torture", "Ventriloquism",
    ];

    public static CharacterSheet Build(
        JsonObject document, CharacterStatBlockDto dto, ResolvedRules rules, IReadOnlyList<ProfileRowDto> profile)
    {
        var c = dto.Characteristics;
        var history = Objects(document["careerHistory"]).ToList();
        var xp = document["xp"] as JsonObject;
        var xpState = new XpState(Int(xp?["total"]) ?? 0, Int(xp?["spent"]) ?? 0);
        var sex = Str(document["sex"]);
        var raceSlug = Str(document["race"]);

        var pieces = CharacterStatBlockProjection.ArmourPieces(dto.Armour);
        var sturdy = dto.Talents.Any(t => t.Slug == "sturdy");
        var movement = c.M is int m && c.SB is int sb
            ? Movement.Rates(m, sb, Movement.HasArmourPenalty(dto.Armour.Select(a => (a.Type, a.Slug)), sturdy))
            : null;

        var trappings = dto.Trappings.Select(t =>
            new SheetTrapping(t.Quantity > 1 ? $"{t.Name} ×{t.Quantity}" : t.Name,
                rules.Trappings.TryGetValue(t.Slug, out var tr) ? tr.Encumbrance * t.Quantity : null)).ToList();
        var armour = dto.Armour.Select(a => new SheetArmour(
            a.Name, LocationList(a.LocationsCovered),
            rules.Armour.TryGetValue(a.Slug, out var ar) ? ar.Encumbrance : null, a.ArmourPoints)).ToList();
        var weaponEnc = dto.Weapons.Sum(w => rules.Weapons.TryGetValue(w.Slug, out var wr) ? wr.Encumbrance ?? 0 : 0);

        return new CharacterSheet(
            dto.Name,
            rules.Entry?.Race?.Name ?? (string.IsNullOrEmpty(raceSlug) ? "" : CharacterStatBlockProjection.TitleCase(raceSlug)),
            string.IsNullOrEmpty(sex) ? "" : char.ToUpperInvariant(sex[0]) + sex[1..],
            string.Join(" → ", history.Select(h => Str(h["careerSlug"]) is { } slug
                ? rules.CareerNames.GetValueOrDefault(slug) ?? CharacterStatBlockProjection.TitleCase(slug) : "")),
            $"Total {xpState.Total} · Spent {xpState.Spent} · Unspent {xpState.Available}",
            profile.Count == 0
                ? NoCareerColumns(document, c)
                : ProfileColumns(profile, history.Count > 0 ? history[^1]["advancesTaken"] as JsonObject : null),
            [.. dto.Talents.Select(t => new SheetTalent(t.Times > 1 ? $"{t.Name} ×{t.Times}" : t.Name, t.Description))],
            [.. dto.Skills.Select(s => Skill(s, dto, rules))],
            trappings,
            c.S is int str ? Encumbrance.EncumbranceLimit(str, raceSlug == "dwarf" ? CarrierKind.Dwarf : CarrierKind.Standard) : null,
            trappings.Sum(t => t.Enc ?? 0) + weaponEnc + armour.Sum(a => a.Enc ?? 0),
            [.. dto.Weapons.Select(w => new SheetWeapon(
                w.Name, rules.Weapons.TryGetValue(w.Slug, out var wr) ? wr.GroupName : "",
                w.Damage is int d ? d.ToString() : w.DamageFormula, w.Range, w.Reload,
                string.Join(", ", w.Qualities.Select(q => q.Name))))],
            armour,
            new SheetArmourPoints(
                At("Head"), At("Right Arm"), At("Left Arm"), At("Body"), At("Right Leg"), At("Left Leg")),
            dto.Skills.FirstOrDefault(s => string.Equals(s.Name, "Dodge Blow", StringComparison.OrdinalIgnoreCase) && s.Specialisation is null)?.EffectiveValue is int dodge ? $"{dodge}%" : null,
            movement,
            c.W,
            new SheetCombatScores(c.WS, c.BS, c.Ag, c.SB, c.TB, c.FP),
            dto.Money,
            // Bestiary Lores spells excluded: the sheet PDF is PC-only.
            [.. dto.Spells.Select(s => new SheetSpell(s.Name, s.CastingNumber, s.CastingTime, s.Ingredient, s.Description))])
        {
            Fate = CompactCard.CurrentFate(document),
        };

        int At(string location) => HitLocation.ArmourAt(location, pieces);
    }

    // No career means no advancement state (no profile rows): fall back to the rolled profile (Starting) and the
    // projected characteristics (Current), with no Advance scheme and no ticked boxes.
    private static IReadOnlyDictionary<string, SheetProfileColumn> NoCareerColumns(JsonObject document, CharacteristicsDto c)
    {
        var rolled = document["baseCharacteristics"] as JsonObject;
        var current = new Dictionary<string, int?>
        {
            ["WS"] = c.WS, ["BS"] = c.BS, ["S"] = c.S, ["T"] = c.T, ["Ag"] = c.Ag, ["Int"] = c.Int, ["WP"] = c.WP, ["Fel"] = c.Fel,
            ["A"] = c.A, ["W"] = c.W, ["SB"] = c.SB, ["TB"] = c.TB, ["M"] = c.M, ["Mag"] = c.Mag, ["IP"] = c.IP, ["FP"] = c.FP,
        };
        return current.ToDictionary(p => p.Key, p => new SheetProfileColumn(Int(rolled?[p.Key]) ?? (p.Key is "SB" or "TB" ? p.Value : null), null, p.Value, 0));
    }

    private static IReadOnlyDictionary<string, SheetProfileColumn> ProfileColumns(
        IReadOnlyList<ProfileRowDto> profile, JsonObject? taken) =>
        profile.ToDictionary(r => r.Key, r =>
        {
            if (!Enum.TryParse<AdvanceKey>(r.Key, out var key) || r.Advance is not int ceiling)
            {
                return new SheetProfileColumn(r.Starting, r.Advance is null ? null : "—", r.Current, 0);
            }

            var boxes = Math.Min(AdvanceKeys.BoxesTaken(key, Int(taken?[r.Key]) ?? 0), AdvanceKeys.BoxesTaken(key, ceiling));
            return new SheetProfileColumn(r.Starting, ceiling > 0 ? $"+{ceiling}" : "—", r.Current, boxes);
        });

    private static SheetSkill Skill(CharacterSkillDto s, CharacterStatBlockDto dto, ResolvedRules rules)
    {
        var specialised = !string.IsNullOrEmpty(s.Specialisation);
        var name = SkillNames.TestLineName(s.Name, s.Specialisation);
        var printedBasic = !specialised && BasicOnSheet.Contains(s.Name, StringComparer.OrdinalIgnoreCase);
        var printed = printedBasic || (!specialised && AdvancedOnSheet.Contains(s.Name, StringComparer.OrdinalIgnoreCase));
        var basic = printedBasic || (!printed
            && rules.Skills.TryGetValue(s.Slug, out var row) && string.Equals(row.Type, "Basic", StringComparison.OrdinalIgnoreCase));
        var related = dto.Talents.Where(t => t.Lines.Any(l => string.Equals(l.Skill, name, StringComparison.OrdinalIgnoreCase)
            || string.Equals(l.Skill, s.Name, StringComparison.OrdinalIgnoreCase))).Select(t => t.Name);
        return new SheetSkill(
            printed ? (printedBasic ? BasicOnSheet : AdvancedOnSheet).First(p => string.Equals(p, s.Name, StringComparison.OrdinalIgnoreCase)) : name,
            s.Characteristic, basic, printed, s.EffectiveValue, s.Mastery >= 10, s.Mastery >= 20, string.Join(", ", related));
    }

    private static string LocationList(string locationsCovered)
    {
        try
        {
            return string.Join(", ", JsonSerializer.Deserialize<string[]>(locationsCovered) ?? []);
        }
        catch (JsonException)
        {
            return locationsCovered;
        }
    }

    private static IEnumerable<JsonObject> Objects(JsonNode? node) => node is JsonArray a ? a.OfType<JsonObject>() : [];

    private static int? Int(JsonNode? n) => n is JsonValue v && v.TryGetValue<int>(out var i) ? i : null;

    private static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}
