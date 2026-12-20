namespace WFRP.Api.Endpoints.Rules.Dtos;

public record BookDto(string Code, string Title, string? Description);

public record SkillDto(
    string Slug, string Name, string Characteristic, string Type,
    string Description, bool IsGrouped, string Book);

public record TalentDto(
    string Slug, string Name, string Description, int? MaxTimes,
    bool IsTrait, bool HasUnextractedRules, string Book);

/// <summary>
/// A quality always carries its description — `api-surface.md` §1's "more useful information" —
/// and its own <c>Book</c>, since a quality can be printed in a different book than the weapon
/// that carries it.
/// </summary>
public record WeaponQualityDto(string Slug, string Name, string Description, string Book);

public record WeaponDto(
    string Slug, string Name, string Class, string? Cost, int? Encumbrance, string GroupName,
    string DamageFormula, string? Range, string? Reload, string? Availability, bool TwoHanded,
    IReadOnlyList<WeaponQualityDto> Qualities, string Book, bool Natural);

public record ArmourDto(
    string Slug, string Name, string Type, string? Cost, int Encumbrance,
    string LocationsCovered, int ArmourPoints, string Availability, string Book);

public record TrappingDto(
    string Slug, string Name, string Category, string? Cost,
    int Encumbrance, string Availability, string Book);

public record LoreDto(
    string Slug, string Name, string Type, SkillRef? LoreSkill,
    string? LoreSkillSpecialisation, bool IsNpcOnly, string Book);

public record SpellDto(
    string Slug, string Name, string LoreSlug, int CastingNumber, string CastingTime,
    string? Range, string? Target, string? Duration, string? Ingredient, int? IngredientBonus,
    string Description, string Book);
