using WFRP.Api.Characters;

namespace WFRP.Api.Endpoints.Characters;

/// <summary>
/// The wire shape for one advancement purchase. <c>Kind</c> is <c>characteristic</c>, <c>skill</c>,
/// <c>skillMastery</c>, <c>talent</c>, <c>careerEntry</c>, <c>specialTraining</c> or <c>freeAdvance</c>;
/// other fields are null unless that kind needs them. What the character already holds is read from the
/// saved document, never taken from the request. <c>Picks</c> answers a career entry's choice groups.
/// </summary>
public sealed record AdvancePurchaseRequest(
    string Kind,
    string? Key = null,
    string? SkillSlug = null,
    string? Spec = null,
    string? TalentSlug = null,
    string? TargetCareerSlug = null,
    string? SpecialTrainingKind = null,
    IReadOnlyDictionary<string, IReadOnlyList<PickDto>>? Picks = null);

/// <summary>A choice for one group: a skill (with its specialisation), a talent slug, or a trapping option slug.</summary>
public sealed record PickDto(string Slug, string? Spec = null);

/// <summary>Finish career's choices, keyed by group (<c>skill:3</c>, <c>talent:1</c>).</summary>
public sealed record FinishRequest(IReadOnlyDictionary<string, IReadOnlyList<PickDto>>? Picks = null);

/// <summary>What the Advancement tab shows for the current career -- every flag decided by WFRP.Rules (AD-13).
/// <c>Xp</c> is null for an NPC (no XP).</summary>
public sealed record AdvancementDto(
    string CareerSlug,
    string CareerName,
    bool IsCreatureCareer,
    XpDto? Xp,
    bool Locked,
    bool CreationChoicesOpen,
    IReadOnlyList<CharacteristicProgressDto> Characteristics,
    IReadOnlyList<GroupProgressDto> Skills,
    IReadOnlyList<GroupProgressDto> Talents,
    IReadOnlyList<PurchaseDto> SpecialTraining,
    int Taken,
    int Total,
    bool Completed,
    FinishQuoteDto Finish,
    IReadOnlyList<CareerHistoryDto> History,
    IReadOnlyList<ProfileRowDto> Profile,
    string? LockNote,
    bool StartingTrappingsMissing);

public sealed record XpDto(int Total, int Spent, int Available);

public sealed record CharacteristicProgressDto(string Key, int Ceiling, int Taken, int Cost, bool CanBuy, bool Affordable, int? UndoIndex, int Step);

public sealed record GroupProgressDto(string Key, bool Satisfied, int Needed, IReadOnlyList<OptionProgressDto> Options);

/// <summary><c>Status</c>: open | takenThisCareer | takenEarlier | closed. <c>BuyKind</c>: skill | mastery | talent, or null.</summary>
public sealed record OptionProgressDto(string Slug, string? Spec, string Label, string Status, string? BuyKind, int Cost, bool Affordable, int? UndoIndex, bool NeedsSpec);

public sealed record PurchaseDto(int Index, string Kind, string Target, string? Spec, int Xp);

public sealed record FinishQuoteDto(int Advances, int Skills, int Talents, int Xp);

/// <summary><c>Status</c>: current | completed | left.</summary>
public sealed record CareerHistoryDto(string CareerSlug, string CareerName, string Status);

/// <summary>One career the picker offers. <c>Group</c>: exit | basic | creature. <c>Cost</c> and the GM flag come
/// from the engine; <c>Refusal</c> is its message when entry is not legal (then <c>Cost</c> is null).</summary>
public sealed record CareerOptionDto(
    string Slug, string Name, string Group, int? Cost, bool RequiresGmApproval, string? Refusal, IReadOnlyList<string> TrappingsGained);

/// <summary>A group entering a career needs a pick for (<c>trapping:2</c>, and for a creature career
/// <c>skill:1</c>/<c>talent:3</c>); <c>Needed</c> is N for an "any N" skill.</summary>
public sealed record EntryGroupDto(string Key, int Needed, IReadOnlyList<EntryOptionDto> Options);

/// <summary>One option of an entry group; <c>NeedsSpec</c> when the specialisation is typed ("any one").</summary>
public sealed record EntryOptionDto(string Slug, string? Spec, string Label, bool NeedsSpec);

/// <summary>Every advancement action's answer: the saved character, what is open next, and the
/// "permitted and flagged, never gated" markers of the purchase (a refund has a negative <c>XpCost</c>).</summary>
public sealed record AdvancementActionResponse(
    CharacterResponseDto Character, AdvancementDto Advancement, int XpCost, bool RequiresGmApproval, bool IsSpecialTraining);
