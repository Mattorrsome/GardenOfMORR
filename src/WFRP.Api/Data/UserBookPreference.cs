namespace WFRP.Api.Data;

/// <summary>
/// The middle tier of <c>IBookFilter</c>'s fallback chain: the books a user has active when they
/// send no `?books=`. Read-only in this story — the settings screen that writes it is story 12.
/// <c>SourceBookCode</c> is a code, never a rules-store integer id: the rules DB is regenerated
/// from source on every ingest and its integer ids are not stable across regenerations (AD-4).
/// </summary>
public class UserBookPreference
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public required string SourceBookCode { get; set; }
    public bool Enabled { get; set; }
}
