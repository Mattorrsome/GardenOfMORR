using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data;

namespace WFRP.Api.Endpoints;

public enum SaveOutcome { Saved, Gone, Conflict }

/// <summary>
/// Story 29b: the two guards both jsonb document types share. Writes: Postgres <c>xmin</c> is the
/// concurrency token, an optional <c>If-Match: "&lt;version&gt;"</c> pins it to the version the
/// client read, and a lost race is told apart from a deleted row. Reads: one version seam, so a row
/// from a newer deploy is refused and a stale row is migrated then re-validated, every failure an
/// <see cref="ErrorEnvelope"/>, never a 500 (AD-3).
/// </summary>
public static class DocumentGuards
{
    public const string NewerVersionCode = "document_from_newer_version";

    public static readonly ErrorEnvelope EditConflict = new(
        "edit_conflict", "This was changed somewhere else since you opened it. Reload to get the latest copy.", null);

    // Compare before validating server-owned fields, so a stale snapshot reports an edit conflict.
    public static bool MatchesVersion(string? ifMatch, uint version) =>
        TryParseIfMatch(ifMatch, out var expected) && (expected is null || expected == version);

    private static bool TryParseIfMatch(string? ifMatch, out uint? expected)
    {
        expected = null;
        var value = ifMatch?.Trim();
        if (value is null or "" or "*") return true;
        if (!uint.TryParse(value.Trim('"'), out var parsed)) return false;
        expected = parsed;
        return true;
    }

    /// <summary>
    /// Saves the tracked <paramref name="row"/>. <paramref name="ifMatch"/> is the request's
    /// <c>If-Match</c> header: absent or <c>*</c> means no precondition (last write wins); otherwise the
    /// UPDATE/DELETE only lands while the row's <c>xmin</c> still equals it.
    /// </summary>
    public static async Task<SaveOutcome> SaveAsync(AppDbContext db, object row, string? ifMatch, CancellationToken ct)
    {
        if (!TryParseIfMatch(ifMatch, out var expected))
            return SaveOutcome.Conflict;

        if (expected is not null)
        {
            var version = db.Entry(row).Property("Version");
            version.CurrentValue = expected.Value;
            version.OriginalValue = expected.Value;
        }

        try
        {
            await db.SaveChangesAsync(ct);
            return SaveOutcome.Saved;
        }
        catch (DbUpdateConcurrencyException ex)
        {
            // Gone -> the existence-hiding 404 as before; still there -> someone else's write won.
            return await ex.Entries[0].GetDatabaseValuesAsync(ct) is null ? SaveOutcome.Gone : SaveOutcome.Conflict;
        }
    }

    public static string? IfMatch(HttpContext ctx) => ctx.Request.Headers.IfMatch.ToString() is { Length: > 0 } v ? v : null;

    public static ErrorEnvelope NewerVersion(string what, int rowVersion, int currentVersion) => new(
        NewerVersionCode,
        $"This {what} was saved by a newer version of the app (schemaVersion {rowVersion}; this one reads up to " +
        $"{currentVersion}), so it can't be read or changed here.", null);

    /// <summary>
    /// The read seam's shared core: refuse a newer row; migrate a stale one and schema-validate the
    /// result (only when a migration ran); a throwing step, a corrupt document or an invalid result is
    /// <paramref name="failureCode"/> naming the row's version.
    /// </summary>
    public static bool TryRead(
        string what, int rowVersion, string json, int currentVersion,
        Func<JsonNode, int, int, JsonNode> migrate, Func<JsonElement, ErrorEnvelope?> validate, string failureCode,
        [NotNullWhen(true)] out JsonObject? document, out ErrorEnvelope? error)
    {
        document = null;
        if (rowVersion > currentVersion)
        {
            error = NewerVersion(what, rowVersion, currentVersion);
            return false;
        }

        try
        {
            var node = JsonNode.Parse(json) ?? throw new JsonException("Missing document.");
            if (rowVersion < currentVersion)
            {
                node = migrate(node, rowVersion, currentVersion);
                using var parsed = JsonDocument.Parse(node.ToJsonString());
                if (validate(parsed.RootElement) is { } invalid)
                {
                    throw new InvalidOperationException(invalid.Message);
                }
            }

            document = node.AsObject();
            error = null;
            return true;
        }
        catch (Exception ex) when (ex is InvalidOperationException or JsonException or OverflowException)
        {
            error = new ErrorEnvelope(failureCode, $"Couldn't read this {what} (schemaVersion {rowVersion}): {ex.Message}", null);
            return false;
        }
    }
}
