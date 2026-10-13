namespace WFRP.Api.Data;

/// <summary>
/// A saved encounter (data-model.md §2.4). <see cref="Document"/> is the raw JSON that already passed
/// <c>EncounterSchemaValidator</c> + <c>EncounterReferenceValidator</c> + <c>EncounterInvariants</c>
/// before this row was written. <see cref="Name"/> and <see cref="SchemaVersion"/> are denormalised from
/// the document so list queries avoid parsing jsonb.
/// </summary>
public class EncounterDocument
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public int SchemaVersion { get; set; }
    public required string Name { get; set; }
    public required string Document { get; set; }
    public DateTime CreatedUtc { get; set; }
    public DateTime UpdatedUtc { get; set; }

    /// <summary>Postgres <c>xmin</c>, the optimistic-concurrency token (story 29b). Bumped by every row update; never written by the app.</summary>
    public uint Version { get; set; }
}
