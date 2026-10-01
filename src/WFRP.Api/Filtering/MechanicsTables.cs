using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;

namespace WFRP.Api.Filtering;

/// <summary>
/// AD-10's second centralised exemption (story 26, decided 2026-10-01): the tables a combat or
/// insanity RULE names -- Table 6-3, the <c>OWB:AP-*</c> hit-location tables, Table 9-1, and
/// <c>CriticalEffect</c> -- are mechanics, not optional content, so they resolve regardless of the
/// caller's book selection (every hit-location table is an OWB table; turning OWB off must not
/// remove hit location from the core biped). Only these named lookups ignore the filter; the
/// generic <c>POST /api/roll { tableCode }</c> still honours it. No handler calls
/// <c>IgnoreQueryFilters()</c> for a mechanics table itself.
/// </summary>
public static class MechanicsTables
{
    /// <summary>One column's entries of a rule-named table, ordered by roll (<c>column</c> null for
    /// a single-column table).</summary>
    public static Task<List<RandomTableEntry>> EntriesAsync(
        RulesDbContext db, string tableCode, string? column, CancellationToken ct) =>
        db.RandomTableEntries.IgnoreQueryFilters()
            .Where(e => e.Table.Code == tableCode && e.ColumnKey == column)
            .OrderBy(e => e.RollMin)
            .ToListAsync(ct);

    public static Task<CriticalEffect?> CriticalEffectAsync(
        RulesDbContext db, string location, int effectNumber, CancellationToken ct) =>
        db.CriticalEffects.IgnoreQueryFilters()
            .FirstOrDefaultAsync(c => c.Location == location && c.EffectNumber == effectNumber, ct);

    /// <summary>The Insanity row Table 9-1's <c>ResultRef</c> points at.</summary>
    public static Task<Insanity?> InsanityAsync(RulesDbContext db, string slug, CancellationToken ct) =>
        db.Insanities.IgnoreQueryFilters().FirstOrDefaultAsync(i => i.Slug == slug, ct);
}
