namespace WFRP.Api.Endpoints.Rules.Dtos;

public record CareerSummaryDto(
    string Slug, string Name, string Type, string Description,
    string? Note, IReadOnlyList<string>? RaceRestriction, bool RequiresInsanity, string Book);

public record CareerAdvanceDto(string Stat, int Value);

public record CareerSkillOptionDto(
    string Slug, string Name, string Characteristic, string Type,
    bool IsGrouped, string? Specialisation, string Description);

/// <summary>
/// A wildcard option (`Lesser Magic (any two)`) has no specific talent to point at; an explicit
/// choose-N option carries its <c>From</c> list. Exactly one of the three shapes is populated.
/// </summary>
public record CareerTalentOptionDto(
    TalentRef? Talent, string? WildcardFamily, int? WildcardCount,
    int? ChooseN, IReadOnlyList<TalentRef> From);

/// <summary>
/// The printed text, the trapping/weapon/armour rows it links (2026-11-17) and the printed text
/// those links leave over. The text is what is displayed; the items are what a character gains.
/// </summary>
public record CareerTrappingOptionDto(string Text, IReadOnlyList<TrappingItemDto> Items, string? Remainder, int? Quantity);

/// <summary>One linked row. <c>Kind</c> is <c>trapping</c>, <c>weapon</c> or <c>armour</c>; <c>Craftsmanship</c> is null for a trapping.</summary>
public record TrappingItemDto(string Kind, string Slug, string Name, int Quantity, string? Craftsmanship);

/// <summary>
/// Options sharing a <c>GroupIndex</c> are alternatives — pick one; a single-option group is
/// mandatory. The API projects the choice-group *shape* and never resolves it (AD-16).
/// </summary>
public record ChoiceGroupDto<T>(int GroupIndex, IReadOnlyList<T> Options);

public record CareerDetailDto(
    string Slug, string Name, string Type, string Description,
    string? Note, IReadOnlyList<string>? RaceRestriction, bool RequiresInsanity, string Book,
    IReadOnlyList<CareerAdvanceDto> Advances,
    IReadOnlyList<ChoiceGroupDto<CareerSkillOptionDto>> Skills,
    IReadOnlyList<ChoiceGroupDto<CareerTalentOptionDto>> Talents,
    IReadOnlyList<ChoiceGroupDto<CareerTrappingOptionDto>> Trappings,
    IReadOnlyList<CareerLinkDto> Entries,
    IReadOnlyList<CareerLinkDto> Exits);

public record CareerLinkDto(string Slug, string Name);

/// <summary><c>Description</c> feeds the exit graph's career picker (2026-12-07).</summary>
public record CareerGraphNodeDto(string Slug, string Name, string Type, string Description);

/// <summary>
/// <c>Path</c> is null when no route exists. Under an explicitly-empty book selection nothing is
/// visible, so <c>From</c>/<c>To</c> are null too and the client shows "No books selected".
/// </summary>
public record CareerPathDto(
    CareerLinkDto? From, CareerLinkDto? To,
    IReadOnlyList<CareerGraphNodeDto>? Path, bool BooksExplicitlyEmpty);

public record CareerGraphEdgeDto(string From, string To);

public record CareerGraphDto(
    IReadOnlyList<CareerGraphNodeDto> Nodes,
    IReadOnlyList<CareerGraphEdgeDto> Edges,
    bool BooksExplicitlyEmpty);
