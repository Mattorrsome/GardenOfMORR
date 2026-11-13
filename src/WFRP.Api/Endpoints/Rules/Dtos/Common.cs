namespace WFRP.Api.Endpoints.Rules.Dtos;

/// <summary>
/// The envelope every rules list endpoint returns. <c>BooksExplicitlyEmpty</c> is what lets the
/// client render "no books selected" rather than "no results" — the two are different answers and
/// a response that cannot tell them apart is the fail-open bug this flag exists to prevent.
/// </summary>
public record RulesList<T>(IReadOnlyList<T> Items, bool BooksExplicitlyEmpty);

/// <summary>Race is always <c>{ slug, name }</c>, never a bare display string (`data-model.md` §2.2).</summary>
public record RaceRef(string Slug, string Name);

public record SkillRef(string Slug, string Name);

public record TalentRef(string Slug, string Name, string Description);

public record TrappingRef(string Slug, string Name);

/// <summary>
/// <c>StatBlock.CareerSlug</c> is polymorphic — it may name a <c>Career</c> or a
/// <c>CreatureCareer</c> row and has no FK. Tagged so the client never has to guess which.
/// </summary>
public record CareerRef(string Slug, string Kind)
{
    public const string Career = "career";
    public const string CreatureCareer = "creature-career";
}
