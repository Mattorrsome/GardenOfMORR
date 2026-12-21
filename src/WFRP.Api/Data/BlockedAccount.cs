namespace WFRP.Api.Data;

/// <summary>
/// Who may not sign in. No email, no display name — the operator identifies a subject id by
/// context. Unique on (Provider, ProviderSubjectId).
/// </summary>
public class BlockedAccount
{
    public Guid Id { get; set; }
    public required string Provider { get; set; }
    public required string ProviderSubjectId { get; set; }
    public DateTime CreatedUtc { get; set; }
}
