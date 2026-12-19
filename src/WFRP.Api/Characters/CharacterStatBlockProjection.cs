using System.Text.Json;
using System.Text.Json.Nodes;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Derived;

namespace WFRP.Api.Characters;

// Field names/shapes match StatBlockDetailDto's wherever a field means the same thing (skill,
// talent, weapon, quality); `DisabledBookCode` is the only addition (AD-10's inline flag).
public sealed record CharacterSkillDto(
    string Slug, string Name, string? Specialisation, string Characteristic, int Mastery,
    int? EffectiveValue, string Description, string? DisabledBookCode, int Bonus);

public sealed record CharacterTalentDto(
    string Slug, string Name, int Times, string Description, string? DisabledBookCode, IReadOnlyList<TestLineDto> Lines);

public sealed record CharacterWeaponDto(
    string Slug, string Name, string Class, string DamageFormula, string? Range, string? Reload,
    bool TwoHanded, string Craftsmanship, bool Equipped,
    IReadOnlyList<WeaponQualityDto> Qualities, string? DisabledBookCode, int? Damage, string? SpecialRule, bool Natural = false);

public sealed record CharacterArmourDto(
    string Slug, string Name, string Type, string LocationsCovered, int? ArmourPoints,
    string Craftsmanship, string? DisabledBookCode);

public sealed record CharacterSpellDto(
    string Slug, string Name, int? CastingNumber, string? CastingTime, string? Range, string? Target,
    string? Duration, string? Ingredient, int? IngredientBonus, string Description, string? DisabledBookCode);

public sealed record CharacterTrappingDto(string Slug, string Name, int Quantity, string? DisabledBookCode);

public sealed record CharacterInsanityDto(
    string Slug, string Name, string Description, string? GainedFrom, string? DisabledBookCode);

public sealed record CharacterInjuryDto(
    string Slug, string Name, string Description, string Location, string? DisabledBookCode);

public sealed record CharacterMoneyDto(int Gc, int S, int P);

public sealed record CharacterStatBlockDto(
    Guid Id, string Name, CharacteristicsDto Characteristics,
    IReadOnlyList<CharacterSkillDto> Skills,
    IReadOnlyList<CharacterTalentDto> Talents,
    IReadOnlyList<CharacterWeaponDto> Weapons,
    IReadOnlyList<CharacterArmourDto> Armour,
    IReadOnlyList<CharacterSpellDto> Spells,
    IReadOnlyList<CharacterTrappingDto> Trappings,
    CharacterMoneyDto Money,
    IReadOnlyList<CharacterInsanityDto> Insanities,
    IReadOnlyList<CharacterInjuryDto> Injuries,
    IReadOnlyList<SpecialRuleDto> SpecialRules,
    IReadOnlyList<StatBlockLoreDto> Lores,
    string? Career = null,
    string? Identity = null,
    string? ArmourPoints = null,
    int? Fate = null);

/// <summary>
/// The enriched projection of a saved <c>character.v3</c> document: the one shape the builder
/// preview, the print route and <c>export.md</c> all read (AD-12). **Assembled here, never
/// calculated here** (AD-13): every derived value is a <c>WFRP.Rules.Derived.Characteristics</c>
/// call, and a characteristic that is null on the document stays null (AD-14). A slug that no
/// longer resolves keeps its entry with a title-cased name and no description, and is logged --
/// never dropped, never a 500. A bestiary NPC (<c>statBlockSlug</c>) also shows its entry's special
/// rules (bonus sources too), lores, armour text and text-only trappings, read from the entry on
/// every call; an entry that no longer resolves contributes nothing and is logged.
/// </summary>
public static class CharacterStatBlockProjection
{
    /// <summary>A weapon row as the stat block shows it -- a saved character's, or a draft's career
    /// pick (2026-11-18). Damage from <paramref name="strengthBonus"/>; a missing row keeps a title-cased name.</summary>
    public static CharacterWeaponDto WeaponDto(
        string slug, Data.Rules.Entities.Weapon? row, string craftsmanship, bool equipped, int? strengthBonus, string? disabledBookCode) =>
        new(slug, row?.Name ?? TitleCase(slug), row?.Class ?? "", row?.DamageFormula ?? "", row?.Range, row?.Reload,
            row?.TwoHanded ?? false, craftsmanship, equipped,
            row is null ? [] : [.. row.QualityLinks.Select(l => l.Quality.ToDto()).OrderBy(q => q.Slug, StringComparer.Ordinal)],
            disabledBookCode,
            row is null || strengthBonus is not int sb ? null : Damage.EvaluateDamageFormula(row.DamageFormula, sb),
            row?.SpecialRule, row?.Natural ?? false);

    /// <summary>An armour row as the stat block shows it (see <see cref="WeaponDto"/>).</summary>
    public static CharacterArmourDto ArmourDto(string slug, Data.Rules.Entities.Armour? row, string craftsmanship, string? disabledBookCode) =>
        new(slug, row?.Name ?? TitleCase(slug), row?.Type ?? "", row?.LocationsCovered ?? "", row?.ArmourPoints,
            craftsmanship, disabledBookCode);

    public static CharacterStatBlockDto Build(
        Guid id, string name, JsonObject document, ResolvedRules rules, IBookFilter books, ILogger log)
    {
        var equipment = document["equipment"] as JsonObject;

        // Starting Profile talents included (2026-11-17); one reader for every profile path.
        var currentProfile = CharacterProfile.Current(document, CharacterProfile.Catalog(rules.Talents.Values));
        int? Current(string key) => currentProfile[key];

        string? Disabled(string bookCode) =>
            books.IsUnrestricted || books.BookCodes.Contains(bookCode) ? null : bookCode;

        T? Resolve<T>(IReadOnlyDictionary<string, T> rows, string kind, string slug) where T : class
        {
            if (rows.TryGetValue(slug, out var row))
            {
                return row;
            }

            log.LogWarning("Saved character {CharacterId} references {Kind} '{Slug}' which no longer resolves", id, kind, slug);
            return null;
        }

        var entry = rules.Entry;
        if (entry is null && document["statBlockSlug"] is JsonValue missingEntry && missingEntry.TryGetValue<string>(out var missingSlug))
        {
            log.LogWarning("Saved character {CharacterId} references stat block '{Slug}' which no longer resolves", id, missingSlug);
        }

        var strength = Current("S");
        var toughness = Current("T");
        var characteristics = new CharacteristicsDto(
            Current("WS"), Current("BS"), strength, toughness, Current("Ag"), Current("Int"), Current("WP"), Current("Fel"),
            Current("A"), Current("W"),
            strength is int s ? Characteristics.StrengthBonus(s) : null,
            toughness is int t ? Characteristics.ToughnessBonus(t) : null,
            Current("M"), Current("Mag"), Current("IP"), Current("FP"));

        // Talents from a disabled book still grant their bonuses: a saved character resolves
        // regardless of the book selection (AD-10's saved-character exemption).
        // A skill saved twice (a racial skill also picked from the career) is one skill taken again:
        // one row, +10 mastery per repeat (HeldSkills.Merge), never two rows sharing an identity.
        var allSkillItems = Items(document, "skills").ToList();
        var held = HeldSkills.Merge([], [.. allSkillItems.Select(i => new HeldSkill(Str(i, "skillSlug")!, Str(i, "spec"), i["mastery"]?.GetValue<int>() ?? 0))]);
        var skillItems = allSkillItems.DistinctBy(i => (Str(i, "skillSlug"), Str(i, "spec")?.ToLowerInvariant())).ToList();
        var totals = TestTotals.Compute(
            TestTotalsInput.Characteristics(characteristics),
            held,
            [.. Items(document, "talents")
                .Select(i => rules.Talents.GetValueOrDefault(Str(i, "talentSlug")!))
                .OfType<Data.Rules.Entities.Talent>()
                .Select(TestTotalsInput.FromTalent),
             .. rules.EntrySpecialRules.Select(TestTotalsInput.FromSpecialRule)],
            rules.SkillCatalog);

        var skills = skillItems.Select((i, index) =>
        {
            var slug = Str(i, "skillSlug")!;
            var mastery = held[index].Mastery;
            var row = Resolve(rules.Skills, "skill", slug);
            return new CharacterSkillDto(
                slug, row?.Name ?? TitleCase(slug), Str(i, "spec"), row?.Characteristic ?? "", mastery,
                row is null ? null : totals.Skills[index].Total,
                row?.Description ?? "", row is null ? null : Disabled(row.SourceBook.Code), totals.Skills[index].Bonus);
        }).ToList();

        var talents = Items(document, "talents").Select(i =>
        {
            var slug = Str(i, "talentSlug")!;
            var row = Resolve(rules.Talents, "talent", slug);
            return new CharacterTalentDto(
                slug, row?.Name ?? TitleCase(slug), i["times"]?.GetValue<int>() ?? 1, row?.Description ?? "",
                row is null ? null : Disabled(row.SourceBook.Code), TestTotalsInput.LinesFor(totals, slug));
        }).ToList();

        var weapons = Items(equipment, "weapons").Select(i =>
        {
            var slug = Str(i, "weaponSlug")!;
            var row = Resolve(rules.Weapons, "weapon", slug);
            return WeaponDto(slug, row, Str(i, "craftsmanship") ?? "Common", i["equipped"]?.GetValue<bool>() ?? false,
                characteristics.SB, row is null ? null : Disabled(row.SourceBook.Code));
        }).ToList();

        var armour = Items(equipment, "armour").Select(i =>
        {
            var slug = Str(i, "armourSlug")!;
            var row = Resolve(rules.Armour, "armour", slug);
            return ArmourDto(slug, row, Str(i, "craftsmanship") ?? "Common", row is null ? null : Disabled(row.SourceBook.Code));
        }).ToList();
        armour.AddRange(entry?.Armour.SelectMany(EntryArmour) ?? []);

        var spells = Items(document, "spells").Select(i =>
        {
            var slug = Str(i, "spellSlug")!;
            var row = Resolve(rules.Spells, "spell", slug);
            return new CharacterSpellDto(
                slug, row?.Name ?? TitleCase(slug), row?.CastingNumber, row?.CastingTime, row?.Range, row?.Target,
                row?.Duration, row?.Ingredient, row?.IngredientBonus, row?.Description ?? "",
                row is null ? null : Disabled(row.SourceBook.Code));
        }).ToList();

        var trappings = Items(equipment, "trappings").Select(i =>
        {
            var slug = Str(i, "trappingSlug")!;
            var row = Resolve(rules.Trappings, "trapping", slug);
            return new CharacterTrappingDto(
                slug, row?.Name ?? TitleCase(slug), i["quantity"]?.GetValue<int>() ?? 1,
                row is null ? null : Disabled(row.SourceBook.Code));
        }).ToList();
        trappings.AddRange(entry?.Trappings.Where(t => t.Trapping is null)
            .Select(t => new CharacterTrappingDto("", t.Text, t.Quantity ?? 1, null)) ?? []);
        trappings.AddRange(Items(document, "textTrappings")
            .Select(i => new CharacterTrappingDto("", Str(i, "text")!, i["quantity"]?.GetValue<int>() ?? 1, null)));

        var insanities = Items(document, "insanities").Select(i =>
        {
            var slug = Str(i, "insanitySlug")!;
            var row = Resolve(rules.Insanities, "insanity", slug);
            return new CharacterInsanityDto(
                slug, row?.Name ?? TitleCase(slug), row?.Description ?? "", Str(i, "gainedFrom"),
                row is null ? null : Disabled(row.SourceBook.Code));
        }).ToList();

        var injuries = Items(document, "injuries").Select(i =>
        {
            var slug = Str(i, "injurySlug")!;
            var row = Resolve(rules.Injuries, "injury", slug);
            return new CharacterInjuryDto(
                slug, row?.Name ?? TitleCase(slug), row?.Description ?? "", Str(i, "location") ?? "",
                row is null ? null : Disabled(row.SourceBook.Code));
        }).ToList();

        var careers = Items(document, "careerHistory")
            .Select(h => rules.CareerNames.GetValueOrDefault(Str(h, "careerSlug")!) ?? TitleCase(Str(h, "careerSlug")!)).ToList();
        var identity = IdentityLine(
            entry?.Race?.Name ?? (Str(document, "race") is { Length: > 0 } race ? TitleCase(race) : null),
            careers.Count > 0 ? careers[^1] : null, careers.Count > 1 ? careers[^2] : null, Str(document, "sex"));

        var money = equipment?["money"] as JsonObject;
        return new CharacterStatBlockDto(
            id, name, characteristics, skills, talents, weapons, armour, spells, trappings,
            new CharacterMoneyDto(
                money?["gc"]?.GetValue<int>() ?? 0, money?["s"]?.GetValue<int>() ?? 0, money?["p"]?.GetValue<int>() ?? 0),
            insanities, injuries,
            [.. entry?.SpecialRules.Select(r => r with { Lines = TestTotalsInput.LinesFor(totals, r.Slug) }) ?? []],
            entry?.Lores ?? [],
            CareerLine([.. Items(document, "careerHistory").Select(h =>
            {
                var slug = Str(h, "careerSlug")!;
                return (rules.CareerNames.GetValueOrDefault(slug) ?? TitleCase(slug), h["completed"]?.GetValue<bool>() ?? false);
            })]),
            identity,
            ArmourPointsLine(armour),
            document["kind"]?.GetValue<string>() == "npc" ? null : WFRP.Api.Export.CompactCard.CurrentFate(document));
    }

    /// <summary>`Head n · Arms n · Body n · Legs n` for worn armour (null with none): the one line both the card
    /// exports and the print route show, so the client never adds up coverage (AD-13).</summary>
    public static string? ArmourPointsLine(IReadOnlyList<CharacterArmourDto> armour) =>
        armour.Count == 0 ? null : ArmourPointsFromPieces(ArmourPieces(armour));

    /// <summary>Worn armour as per-column pieces, the input <c>HitLocation.ArmourAt</c> sums over.</summary>
    public static IReadOnlyList<WFRP.Rules.Combat.LocationArmour> ArmourPieces(IReadOnlyList<CharacterArmourDto> armour) =>
        [.. armour.Where(a => a.LocationsCovered != "")
            .Select(a => WFRP.Rules.Combat.LocationArmour.FromCoverage(
                JsonSerializer.Deserialize<string[]>(a.LocationsCovered) ?? [], a.ArmourPoints ?? 0))];

    public static string ArmourPointsFromPieces(IReadOnlyList<WFRP.Rules.Combat.LocationArmour> pieces) =>
        string.Join(" · ", new[] { "Head", "Arms", "Body", "Legs" }.Select(l => $"{l} {WFRP.Rules.Combat.HitLocation.ArmourAt(l, pieces)}"));

    /// <summary>A bestiary entry's identity line: its race, then its career (title-cased slug).</summary>
    public static string? BestiaryIdentity(RaceRef? race, CareerRef? career) =>
        IdentityLine(race?.Name, career is null ? null : TitleCase(career.Slug), null, null);

    /// <summary>The compact card's identity line: `Race, Career (ex-Previous), Sex`, each part only when present.</summary>
    public static string? IdentityLine(string? race, string? career, string? previousCareer, string? sex)
    {
        var parts = new[]
        {
            race,
            career is null ? null : previousCareer is null ? career : $"{career} (ex-{previousCareer})",
            string.IsNullOrEmpty(sex) ? null : char.ToUpperInvariant(sex[0]) + sex[1..],
        }.Where(p => !string.IsNullOrEmpty(p)).ToList();
        return parts.Count == 0 ? null : string.Join(", ", parts);
    }

    /// <summary>The stat block's Career line: the current career (the last entry), then the earlier ones most
    /// recent first, each marked Completed or Left. Null for no career.</summary>
    public static string? CareerLine(IReadOnlyList<(string Name, bool Completed)> history) =>
        history.Count switch
        {
            0 => null,
            1 => history[0].Name,
            _ => $"{history[^1].Name} · Earlier: "
                + string.Join(", ", history.Take(history.Count - 1).Reverse().Select(h => $"{h.Name} ({(h.Completed ? "Completed" : "Left")})")),
        };

    /// <summary>A stat block's armour line ("Leather Jerkin", AP per location) as armour rows: one
    /// per distinct AP value covering the locations at it, so combat reads the right AP; a line with
    /// no AP anywhere is one display-only row.</summary>
    private static IEnumerable<CharacterArmourDto> EntryArmour(StatBlockArmourDto a)
    {
        var rows = new[] { ("Head", a.APHead), ("Arms", a.APArms), ("Body", a.APBody), ("Legs", a.APLegs) }
            .Where(x => x.Item2 > 0)
            .GroupBy(x => x.Item2)
            .Select(g => new CharacterArmourDto(
                "", a.ArmourText, "", JsonSerializer.Serialize(g.Select(x => x.Item1)), g.Key, "Common", null))
            .ToList();
        return rows.Count > 0 ? rows : [new CharacterArmourDto("", a.ArmourText, "", "", null, "Common", null)];
    }

    /// <summary>`slug-case` to `Title Case` -- same convention the client's draft adapters use for a
    /// slug with no row behind it.</summary>
    internal static string TitleCase(string slug) =>
        string.Join(' ', slug.Split('-', StringSplitOptions.RemoveEmptyEntries)
            .Select(w => char.ToUpperInvariant(w[0]) + w[1..]));

    private static IEnumerable<JsonObject> Items(JsonObject? container, string array) =>
        container?[array] is JsonArray items ? items.OfType<JsonObject>() : [];

    private static string? Str(JsonObject o, string key) =>
        o[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}
