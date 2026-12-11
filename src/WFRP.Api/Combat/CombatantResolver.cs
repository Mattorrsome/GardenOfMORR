using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Endpoints.Roll;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Rules.Combat;

namespace WFRP.Api.Combat;

internal sealed record CombatWeapon(string Slug, string Name, string Class, string DamageFormula, IReadOnlyList<string> Qualities, bool Natural = false);

/// <summary>A character's own sheet state, read straight from the document (no arithmetic).</summary>
internal sealed record SheetState(int Wounds, int Fortune, int Fate, int Insanity);

internal sealed record CombatProfile(
    CombatantDto Ref, CharacteristicsDto Characteristics, IReadOnlyList<CombatWeapon> Weapons,
    IReadOnlyList<LocationArmour> Armour, string HitLocationTableCode, int? InsanityPoints,
    SheetState? State = null, CharacterStatBlockDto? Sheet = null);

/// <summary>
/// The one ref resolver for every roll route and the encounter runner (story 26, promoted by story 27).
/// A character must be the caller's own (there is no public flag on <c>CharacterDocument</c> yet); its
/// values come through the same <see cref="SavedCharacterResolver"/> + <see cref="CharacterStatBlockProjection"/>
/// path the statblock route uses (AD-10's filter-ignoring seam). A stat block is likewise resolved
/// regardless of the book selection. A missing or foreign reference is a value, never an exception.
/// </summary>
internal static class CombatantResolver
{
    public const string CharacterHitLocationTable = "OWB:AP-1"; // a character carries none (Combat.md:108)

    public static async Task<(CombatProfile? Profile, ErrorEnvelope? Error)> ResolveAsync(
        RollRef? reference, string field, Guid userId, AppDbContext appDb, RulesDbContext db, IBookFilter books,
        ILogger log, CancellationToken ct)
    {
        switch (reference)
        {
            case { Kind: "character", Id: { } id }:
            {
                var row = await appDb.Characters.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
                if (row is null)
                {
                    return (null, Unresolved(field, $"character '{id}'"));
                }

                if (!CharacterEndpoints.TryReadDocument(row, out var document, out var readError))
                {
                    return (null, readError! with { Field = field });
                }

                var sheet = CharacterStatBlockProjection.Build(
                    row.Id, row.Name, document, await SavedCharacterResolver.ResolveAsync(db, document, ct), books, log);
                var state = document["state"];
                var insanity = state?["insanity"]?.GetValue<int>() ?? 0;
                return (new CombatProfile(
                    new CombatantDto("character", id.ToString(), row.Name), sheet.Characteristics,
                    [.. sheet.Weapons.Where(w => w.Class != "")
                        .Select(w => new CombatWeapon(w.Slug, w.Name, w.Class, w.DamageFormula, [.. w.Qualities.Select(q => q.Name)], w.Natural))],
                    [.. sheet.Armour.Where(a => a.LocationsCovered != "")
                        .Select(a => LocationArmour.FromCoverage(
                            JsonSerializer.Deserialize<string[]>(a.LocationsCovered) ?? [], a.ArmourPoints ?? 0))],
                    CharacterHitLocationTable, insanity,
                    new SheetState(
                        state?["wounds"]?.GetValue<int>() ?? 0, state?["fortune"]?.GetValue<int>() ?? 0,
                        state?["fate"]?.GetValue<int>() ?? 0, insanity), sheet), null);
            }

            case { Kind: "statBlock", Slug: { } slug }:
            {
                var block = await db.StatBlocks.IgnoreQueryFilters()
                    .Include(s => s.Characteristics)
                    .Include(s => s.Weapons).ThenInclude(w => w.Weapon).ThenInclude(w => w.QualityLinks).ThenInclude(l => l.Quality)
                    .Include(s => s.Armour)
                    .AsSplitQuery()
                    .FirstOrDefaultAsync(s => s.Slug == slug, ct);
                if (block is null)
                {
                    return (null, Unresolved(field, $"stat block '{slug}'"));
                }

                var c = block.Characteristics;
                return (new CombatProfile(
                    new CombatantDto("statBlock", block.Slug, block.Name),
                    new CharacteristicsDto(c?.WS, c?.BS, c?.S, c?.T, c?.Ag, c?.Int, c?.WP, c?.Fel, c?.A, c?.W, c?.SB, c?.TB, c?.M, c?.Mag, c?.IP, c?.FP),
                    // The unarmed row is skipped: the roll routes' own no-weapon path is Unarmed.
                    [.. block.Weapons.Where(w => !w.Weapon.Unarmed).DistinctBy(w => w.Weapon.Slug)
                        .Select(w => new CombatWeapon(w.Weapon.Slug, w.Weapon.Name, w.Weapon.Class, w.DamageFormula ?? w.Weapon.DamageFormula,
                            [.. w.Weapon.QualityLinks.Select(l => l.Quality.Name)], w.Weapon.Natural))],
                    [.. block.Armour.Select(a => new LocationArmour(a.APHead, a.APArms, a.APBody, a.APLegs))],
                    block.HitLocationTableCode, c?.IP), null);
            }

            default:
                return (null, new ErrorEnvelope(
                    "invalid_reference", "A reference is { kind: \"character\", id } or { kind: \"statBlock\", slug }.", field));
        }
    }

    public static ErrorEnvelope Unresolved(string field, string what) =>
        new("reference_unresolved", $"The referenced {what} does not exist or is not yours.", field);
}
