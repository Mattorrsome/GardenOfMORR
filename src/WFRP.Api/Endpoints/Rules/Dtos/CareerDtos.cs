namespace WFRP.Api.Endpoints.Rules.Dtos;

public record CareerSummaryDto(
    string Slug, string Name, string Type, string Description,
    string? Note, string? RaceRestriction, bool RequiresInsanity, string Book);

public record CareerAdvanceDto(string Stat, int Value);

public record CareerSkillOptionDto(
    string Slug, string Name, string Characteristic, string Type,
    bool IsGrouped, string? Specialisation);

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
    string? Note, string? RaceRestriction, bool RequiresInsanity, string Book,
    IReadOnlyList<CareerAdvanceDto> Advances,
    IReadOnlyList<ChoiceGroupDto<CareerSkillOptionDto>> Skills,
    IReadOnlyList<ChoiceGroupDto<CareerTalentOptionDto>> Talents,
    IReadOnlyList<ChoiceGroupDto<CareerTrappingOptionDto>> Trappings,
    IReadOnlyList<CareerRef> Exits);

public record CareerGraphNodeDto(string Slug, string Name, string Type);

public record CareerGraphEdgeDto(string From, string To);

public record CareerGraphDto(
    IReadOnlyList<CareerGraphNodeDto> Nodes,
    IReadOnlyList<CareerGraphEdgeDto> Edges,
    bool BooksExplicitlyEmpty);
