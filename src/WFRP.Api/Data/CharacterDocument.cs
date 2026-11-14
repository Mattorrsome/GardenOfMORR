namespace WFRP.Api.Data;

/// <summary>
/// A saved character/NPC (data-model.md §2.1, §2.5). <see cref="Document"/> is the raw JSON that
/// already passed <c>CharacterSchemaValidator</c> + <c>CharacterReferenceValidator</c> +
/// <c>CharacterInvariants</c> before this row was written (AD-6, AD-11) — the row round-trips it
/// verbatim. Enrichment and derived values (current characteristics, SB/TB, wounds maximum, …) are
/// computed at read time from this document plus <c>RulesDbContext</c> (AD-13) and are never stored
/// here. <see cref="Name"/> is denormalised from <c>document.name</c> purely so list queries avoid
/// parsing jsonb per request; it is copied on every write and never edited independently.
/// </summary>
public class CharacterDocument
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public int SchemaVersion { get; set; }
    public required string Name { get; set; }

    /// <summary>Denormalised from <c>document.kind</c> (<c>pc</c> or <c>npc</c>) like <see cref="Name"/>, so the list can filter without parsing jsonb. Nullable: expand migration, backfilled from the document.</summary>
    public string? Kind { get; set; }
    public required string Document { get; set; }
    public DateTime CreatedUtc { get; set; }
    public DateTime UpdatedUtc { get; set; }

    /// <summary>Postgres <c>xmin</c>, the optimistic-concurrency token (story 29b). Bumped by every row update; never written by the app.</summary>
    public uint Version { get; set; }
}
