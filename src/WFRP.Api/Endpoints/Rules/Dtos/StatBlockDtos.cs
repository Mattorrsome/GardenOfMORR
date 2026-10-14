namespace WFRP.Api.Endpoints.Rules.Dtos;

/// <summary>
/// Every value is nullable and serialises as JSON <c>null</c>, never <c>0</c> and never omitted
/// (AD-14). A Skeleton's `–` Int and a Zombie's `0%` BS are mechanically different.
/// </summary>
public record CharacteristicsDto(
    int? WS, int? BS, int? S, int? T, int? Ag, int? Int, int? WP, int? Fel,
    int? A, int? W, int? SB, int? TB, int? M, int? Mag, int? IP, int? FP);

/// <summary>
/// <c>EffectiveValue</c> comes from <c>WFRP.Rules.Derived.Characteristics.EffectiveSkillValue</c>,
/// and is <c>null</c> — never coalesced — when the creature lacks the governing characteristic.
/// </summary>
public record StatBlockSkillDto(
    int GroupIndex, string Slug, string Name, string? Specialisation,
    string Characteristic, int Mastery, int? EffectiveValue, string Description);

public record StatBlockTalentDto(
    int GroupIndex, string Slug, string Name, string Description, int? Parameter);

public record StatBlockWeaponDto(
    int GroupIndex, string Slug, string Name, string Class, string DamageFormula,
    string? Range, string? Reload, bool TwoHanded, int? Quantity, string? Note,
    IReadOnlyList<WeaponQualityDto> Qualities);

public record StatBlockArmourDto(string ArmourText, int APHead, int APArms, int APBody, int APLegs);

public record StatBlockTrappingDto(string Text, TrappingRef? Trapping, int? Quantity);

/// <summary>Resolved to full text; no `See X for rules` pointer ever reaches a response.</summary>
public record SpecialRuleDto(string Slug, string Name, string Text);

/// <summary>The field set of <c>CharacterSpellDto</c>, plus the name of the spell's lore.</summary>
public record StatBlockSpellDto(
    string Slug, string Name, string Lore, int CastingNumber, string CastingTime, string? Range,
    string? Target, string? Duration, string? Ingredient, int? IngredientBonus, string Description);

/// <summary>A lore the creature casts any spell from, with that lore's full spell list.</summary>
public record StatBlockLoreDto(string Slug, string Name, IReadOnlyList<StatBlockSpellDto> Spells);

public record StatBlockSummaryDto(
    string Slug, string Name, string Kind, string? Description, string? Faction,
    RaceRef? Race, CareerRef? Career, string? SlaughterMarginPrinted,
    double? SlaughterMarginComputed, string HitLocationTableCode, string Book);

public record StatBlockDetailDto(
    string Slug, string Name, string Kind, string? Description, string? Faction,
    RaceRef? Race, CareerRef? Career, string? SlaughterMarginPrinted,
    double? SlaughterMarginComputed, string HitLocationTableCode, string Book,
    CharacteristicsDto Characteristics,
    IReadOnlyList<StatBlockSkillDto> Skills,
    IReadOnlyList<StatBlockTalentDto> Talents,
    IReadOnlyList<StatBlockWeaponDto> Weapons,
    IReadOnlyList<StatBlockArmourDto> Armour,
    IReadOnlyList<StatBlockTrappingDto> Trappings,
    IReadOnlyList<SpecialRuleDto> SpecialRules,
    IReadOnlyList<StatBlockLoreDto> Lores,
    IReadOnlyList<StatBlockSpellDto> Spells);
