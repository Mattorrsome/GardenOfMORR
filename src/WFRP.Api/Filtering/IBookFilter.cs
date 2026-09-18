namespace WFRP.Api.Filtering;

/// <summary>
/// The request-scoped book selection that drives <c>RulesDbContext</c>'s global query filter
/// (AD-10). Resolved once per request, before any handler runs, so no endpoint can forget it —
/// and no endpoint ever reads <c>SourceBookId</c> or builds a predicate of its own.
/// </summary>
public interface IBookFilter
{
    /// <summary>True when no selection applies and every book's content is visible.</summary>
    bool IsUnrestricted { get; }

    /// <summary>The selected <c>SourceBook.Id</c> values. Empty plus <see cref="IsUnrestricted"/>
    /// false selects nothing — which is a real answer, never a fall-through to "all".</summary>
    IReadOnlyList<int> BookIds { get; }

    /// <summary>The selected <c>SourceBook.Code</c> values, in the same order as <see cref="BookIds"/>.</summary>
    IReadOnlyList<string> BookCodes { get; }

    /// <summary>
    /// `?books=` was present and empty — an explicit empty set. The client renders
    /// "no books selected" rather than "no results".
    /// </summary>
    bool ExplicitlyEmpty { get; }

    /// <summary>Stable key for the resolved selection, used by output caching and the ETag.</summary>
    string CacheKey { get; }
}
