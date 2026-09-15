namespace WFRP.Api.Data;

/// <summary>
/// Who is allowed to sign in. No email, no display name — the operator identifies a logged
/// subject id by context, not by a stored hint. Unique on (Provider, ProviderSubjectId).
/// </summary>
public class AllowlistEntry
{
    public Guid Id { get; set; }
    public required string Provider { get; set; }
    public required string ProviderSubjectId { get; set; }
    public bool IsAdmin { get; set; }
    public DateTime CreatedUtc { get; set; }
}
