namespace WFRP.Api.Data;

/// <summary>
/// A person who has completed first login. DisplayName is chosen by the user, not derived from
/// the OAuth profile, and is the only user-visible identifier — unique on both
/// (Provider, ProviderSubjectId) and DisplayName. Never add an email column.
/// </summary>
public class AppUser
{
    public Guid Id { get; set; }
    public required string Provider { get; set; }
    public required string ProviderSubjectId { get; set; }
    public required string DisplayName { get; set; }
    public DateTime CreatedUtc { get; set; }
    public bool PlayersRollInitiative { get; set; }
}
