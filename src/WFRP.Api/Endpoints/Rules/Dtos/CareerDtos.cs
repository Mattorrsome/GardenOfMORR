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

public record CareerTrappingOptionDto(string Text, TrappingRef? Trapping, int? Quantity);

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

public record CareerGraphNodeDto(string Slug, string Name, string Type);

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
