using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Characters;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Rules;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Generation;
using WFRP.Rules.Advancement;
using WFRP.Rules.Derived;
using WFRP.Rules.Generation;

namespace WFRP.Api.Endpoints.Npcs;

// ---- Wire DTOs --------------------------------------------------------------------------------
// The draft is the whole stateless contract (story boundary: "the endpoint is stateless: request
// carries the full current draft + which step(s) to (re)roll + any explicit picks; response is
// the updated draft"). It is deliberately NOT the character document shape -- it carries
// generation-only bookkeeping (stale steps, the rolled-vs-overridden career, the pending Shallya's
// Mercy offer) that has no business in a saved character. `npcDraftAdapter.ts` maps it to
// `character.v2` for Save, the same division of labour `StatBlockAdapter.ts` already has for the
// stat-block renderer.

/// <summary>Every value nullable and independently settable, same shape discipline as
/// <c>CharacteristicsDto</c> (AD-14) -- an unrolled characteristic is absent, never zero.</summary>
public sealed record NpcCharacteristicsDto(
    int? WS, int? BS, int? S, int? T, int? Ag, int? Int, int? WP, int? Fel,
    int? A, int? W, int? SB, int? TB, int? M, int? Mag, int? IP, int? FP);

/// <summary><c>Characteristic</c>/<c>EffectiveValue</c> are enrichment (AD-13), appended with
/// defaults so the many hardcoded <c>NpcGenerationContent</c> literals keep compiling positionally
/// -- the endpoint fills both in after <c>RacialGrantFor</c> returns, the same
/// <c>RulesEnrichment.cs</c> "assembled here, never calculated here" idiom the rest of the API
/// uses, never invented by the client.</summary>
public sealed record NpcSkillDto(
    string SkillSlug, string? Specialisation, int Mastery, string Source,
    string Characteristic = "", int? EffectiveValue = null, int Bonus = 0);

public sealed record NpcTalentDto(string TalentSlug, int Times, string Source);

/// <summary><c>Characteristic</c> is the skill's own (only meaningful for <c>Kind: "skill"</c>
/// groups); it rides along on every option, free, since <c>ResolveCareerChoicesAsync</c> already
/// has <c>o.Skill.Characteristic</c> loaded via the existing <c>Include</c>. <c>Specialisation</c>
/// (story 29a, DW-46) is the skill option's own, so the client saves it instead of guessing.
/// <c>Key</c> is the option's identity -- what a selection and <c>ChosenSlug</c> name: the slug, plus
/// the specialisation when there is one, since a group can offer one skill twice ("Common Knowledge
/// (The Empire) or (Kislev)"). Same shape as the client's <c>entryId</c>; not sent, the client derives it.
/// A trapping option (2026-11-17) also carries the rows it links (<c>Items</c>), the printed text
/// those leave over (<c>Remainder</c>) and its printed count (<c>Quantity</c>); null on every other kind.</summary>
public sealed record NpcChoiceGroupOptionDto(
    string Slug, string Label, string? Characteristic = null, string? Specialisation = null,
    IReadOnlyList<TrappingItemDto>? Items = null, string? Remainder = null, int? Quantity = null)
{
    [System.Text.Json.Serialization.JsonIgnore]
    public string Key => Specialisation is null ? Slug : $"{Slug}:{Specialisation.ToLowerInvariant()}";
}

/// <summary>One career choice group, projected fresh from the current career every time the
/// career changes. <c>Kind</c> plus <c>GroupIndex</c> is the group's identity on the wire, because
/// `CareerSkillOption`/`CareerTalentOption`/`CareerTrappingOption` each restart their own
/// `GroupIndex` at zero (data-model.md §1.2) -- a bare int would collide across the three.
/// <c>ChosenEffectiveValue</c> is the chosen skill's target number (base characteristic + 0
/// mastery, since a career-granted skill pick always starts at mastery 0) -- null for a talent/
/// trapping group or an unresolved skill group.</summary>
public sealed record NpcChoiceGroupDto(
    string Kind, int GroupIndex, IReadOnlyList<NpcChoiceGroupOptionDto> Options, string? ChosenSlug,
    int? ChosenEffectiveValue = null, int ChosenBonus = 0);

public sealed record NpcShallyaMercyOfferDto(string Characteristic, int OriginalValue, int ReplacementValue);

/// <summary>NDM Chapter VII's randomised-method overlay onto `character.v2`'s `vampire` block:
/// the bloodline slug rolled on `NDM:7-1` (schema calls it "type") and the Blood Gift slugs
/// fixed/rolled per `NpcGenerationContent.VampireFixedBloodGiftsFor`/`NDM:7-4`.</summary>
public sealed record NpcVampireDto(string Type, IReadOnlyList<string> BloodGifts);

public sealed record NpcDraftDto(
    string? Sex,
    string? Race,
    NpcCharacteristicsDto Characteristics,
    IReadOnlyDictionary<string, int> CharacteristicRolls,
    IReadOnlyList<string> RandomTalents,
    IReadOnlyList<NpcSkillDto> RacialSkills,
    IReadOnlyList<NpcTalentDto> RacialTalents,
    string? CareerSlug,
    string? CareerName,
    /// <summary>The last career Table 2-5 actually rolled, kept even after an override so the
    /// step-row's "Restore roll" link (mockup) has something to restore. Null once the current
    /// `CareerSlug` matches it again, or if a career has never been rolled.</summary>
    string? RolledCareerSlug,
    IReadOnlyList<NpcChoiceGroupDto> CareerChoiceGroups,
    int UnresolvedGroupCount,
    string? FreeAdvanceKey,
    bool ShallyaMercyUsed,
    NpcShallyaMercyOfferDto? PendingShallyaMercyOffer,
    int AdvanceCount,
    /// <summary>Free Advance and the NPC advance-spend merged by <c>AdvanceKey</c> -- the total
    /// above the Starting Profile, same shape as `character.v2`'s own sparse `advances` map.</summary>
    IReadOnlyDictionary<string, int> Advances,
    /// <summary>Steps flagged by the fixed dependency table (Design Notes): invalidated by an
    /// upstream override, kept at their current value, offered a re-roll -- never auto-rerolled.</summary>
    IReadOnlyList<string> StaleSteps,
    IReadOnlyDictionary<string, string> StaleReasons,
    /// <summary>NDM Chapter VII's randomised-method overlay -- bloodline + Blood Gift slugs, or
    /// null until the vampire steps roll it (always null for a non-vampire draft). Mapped straight
    /// into `character.v2`'s `vampire` block by `npcDraftAdapter.ts` on Save.</summary>
    NpcVampireDto? Vampire,
    /// <summary>"career" or "creature-career" for <see cref="CareerSlug"/>; null with no career.</summary>
    string? CareerKind = null,
    /// <summary>The bestiary entry this NPC was seeded from, or null.</summary>
    string? StatBlockSlug = null)
{
    /// <summary>Result lines per talent slug (random, racial and chosen talents alike), from
    /// <c>TestTotals</c>; a talent with none is absent. Recomputed on every response.</summary>
    public IReadOnlyDictionary<string, IReadOnlyList<TestLineDto>> TalentLines { get; init; } =
        new Dictionary<string, IReadOnlyList<TestLineDto>>();

    /// <summary>What <see cref="StatBlockSlug"/>'s entry carries, rebuilt from the slug on every
    /// response (a client copy is ignored); null with no entry or a slug that no longer exists.</summary>
    public NpcEntryContentDto? Entry { get; init; }

    /// <summary>Enrichment (AD-13): <see cref="Characteristics"/> plus <see cref="Advances"/>, with SB/TB
    /// from the advanced S/T -- what the preview shows and the test totals use. Rebuilt every call.</summary>
    public NpcCharacteristicsDto? Current { get; init; }

    /// <summary>Enrichment (2026-11-23): the Advancement profile table's rows; null until a race is rolled.</summary>
    public IReadOnlyList<ProfileRowDto>? Profile { get; init; }

    /// <summary>Enrichment (2026-11-18): the chosen career trappings, for the preview. Rebuilt every call.</summary>
    public DraftEquipmentDto? CareerEquipment { get; init; }

    /// <summary>Enrichment (AD-13): name and rule text keyed <c>"skill:{slug}"</c>/<c>"talent:{slug}"</c>
    /// for every skill/talent the draft names, every career choice option included. Rebuilt every call.</summary>
    public IReadOnlyDictionary<string, NpcRuleTextDto> RuleTexts { get; init; } =
        new Dictionary<string, NpcRuleTextDto>();
}

public sealed record NpcRuleTextDto(string Name, string Description);

/// <summary>A bestiary entry's own content on an NPC draft. Skills and talents carry
/// <c>Source = "statblock:{slug}"</c>; skill totals use the draft's characteristics.</summary>
public sealed record NpcEntryContentDto(
    IReadOnlyList<NpcSkillDto> Skills,
    IReadOnlyList<NpcTalentDto> Talents,
    IReadOnlyList<StatBlockWeaponDto> Weapons,
    IReadOnlyList<StatBlockArmourDto> Armour,
    IReadOnlyList<StatBlockTrappingDto> Trappings,
    IReadOnlyList<SpecialRuleDto> SpecialRules,
    IReadOnlyList<StatBlockLoreDto> Lores,
    IReadOnlyList<StatBlockSpellDto> Spells);

public sealed record NpcGenerateRequest(
    NpcDraftDto? Draft,
    /// <summary>Step keys to (re)roll this call: "sex", "race", "characteristics", "woundsFate",
    /// "randomTalents", "career", "careerChoices", "freeAdvance". Ignored where an explicit value
    /// for that same step is also supplied -- override wins, no roll happens.</summary>
    IReadOnlyList<string>? Steps,
    bool RandomiseAll,
    string? Sex,
    /// <summary>An explicit race slug -- an override, never a roll. Marks characteristics/wounds
    /// &amp; fate/random talents/career stale when it actually changes an existing value.</summary>
    string? Race,
    string? CareerSlug,
    /// <summary>Keyed <c>"{kind}:{groupIndex}"</c> (e.g. <c>"skill:0"</c>) to disambiguate the three
    /// independent `GroupIndex` sequences a career carries.</summary>
    IReadOnlyDictionary<string, string>? CareerChoiceSelections,
    int? AdvanceCount,
    string? AcceptShallyaMercyCharacteristic,
    /// <summary>Routes generation through NDM Chapter VII's randomised method instead of
    /// `WFRPCore` chargen (story 18). `false` for every ordinary NPC -- the frontend only ever
    /// sends `true` once, on the seeding call; every later call in the same draft's lifetime is
    /// recognised via <c>draft.Vampire is not null</c> instead, the same way `draft.Race` persists
    /// without the caller resending it.</summary>
    bool Vampire = false,
    /// <summary>An explicit bloodline slug -- an override, never a roll, the same shape as
    /// <see cref="Race"/>. Marks characteristics/wounds &amp; fate/Blood Gifts stale when it
    /// actually changes an existing rolled bloodline.</summary>
    string? VampireType = null,
    /// <summary>Hand-picked final values (any subset of "WS".."Fel") -- an override, never a roll,
    /// each within its <c>/api/npcs/options</c> range.</summary>
    IReadOnlyDictionary<string, int>? Characteristics = null,
    int? Wounds = null,
    int? Fate = null,
    /// <summary>Talent slugs: exactly the race's random-talent count, distinct, all from Table 2-4.</summary>
    IReadOnlyList<string>? RandomTalents = null,
    /// <summary>Replaces any existing Free Advance key (the roll only fills an empty one).</summary>
    string? FreeAdvanceKey = null);

/// <summary>
/// <c>POST /api/npcs/generate</c> (CAP-5): the nine WFRPCore generation steps wired to real data.
/// Projects <c>RulesDbContext</c> rows into <c>WFRP.Rules.Generation</c>'s plain input types and
/// calls its functions directly -- the only place generation logic runs (AD-13, AD-16). Stateless:
/// every call carries the full draft and returns the updated one; nothing persists here.
///
/// <c>ponytail:</c> Table 2-1 (characteristic bases + Movement) and the two new Sex/Race random
/// tables are not yet ingested into `random_table.seed.json` -- story 16 deferred that explicitly
/// ("whichever future story wires this engine to real data ... ingests them then") and this
/// story's own Code Map lists no ingest task. <see cref="NpcGenerationContent"/> carries them as
/// literal constants (verbatim from `Character Rules Summary.md:71-90` and
/// `rules-engine.md:229-230`), the same treatment `GenerationTests.cs`'s fixtures already use.
/// Upgrade path: ingest the three tables and replace `NpcGenerationContent` with `RulesDbContext`
/// projections, the same way Wounds/Fate/Random Talents/Starting Career already are below.
/// </summary>
public static class NpcGenerationEndpoints
{
    private static readonly string[] AllSteps =
        ["sex", "race", "vampireType", "characteristics", "woundsFate", "randomTalents", "career",
         "careerChoices", "freeAdvance", "vampireBloodGifts"];

    public static void MapNpcGenerationEndpoints(this IEndpointRouteBuilder app)
    {
        // Compute/DB-heavy, same as every other rules-writing endpoint (CharacterEndpoints,
        // SettingsEndpoints) -- an anonymous caller has no business spending roll/DB budget here.
        var npcs = app.MapGroup("/api/npcs").RequireAuthorization();

        npcs.MapGet("/options", async Task<Results<Ok<NpcStepOptionsDto>, BadRequest<ErrorEnvelope>>>
            (string? race, string? vampireType, string? careerSlug, string? statBlockSlug, RulesDbContext db, CancellationToken ct) =>
        {
            var (options, error) = await NpcStepOptions.LoadAsync(db, race, vampireType, careerSlug, statBlockSlug, ct);
            return error is not null ? TypedResults.BadRequest(error) : TypedResults.Ok(options!);
        });

        npcs.MapPost("/generate", async Task<Results<Ok<NpcDraftDto>, BadRequest<ErrorEnvelope>>>
            (NpcGenerateRequest request, RulesDbContext db, CancellationToken ct) =>
        {
            var draft = request.Draft ?? EmptyDraft();
            var dice = new RandomDieSource();
            var steps = new HashSet<string>(request.RandomiseAll ? AllSteps : request.Steps ?? []);
            // `draft.Vampire` persisting across calls the same way `draft.Race` does -- the caller
            // only ever sends `Vampire: true` on the seeding call (`NpcMakerStart.tsx`'s toggle).
            var isVampire = request.Vampire || draft.Vampire is not null;

            // ---- 1. Sex --------------------------------------------------------------------
            if (request.Sex is not null)
            {
                if (request.Sex is not ("male" or "female"))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "invalid_sex", $"'{request.Sex}' is not male or female.", "sex"));
                }

                draft = draft with { Sex = request.Sex };
            }
            else if (steps.Contains("sex"))
            {
                draft = draft with { Sex = RandomTableRoll.Resolve(NpcGenerationContent.SexTable, dice.Roll(100)) };
            }

            // ---- 2. Race -- an override never silently re-rolls the steps it invalidates ---
            var previousRace = draft.Race;
            if (request.Race is not null)
            {
                if (!TryParseRace(request.Race, out _))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "unknown_race", $"'{request.Race}' is not a playable race.", "race"));
                }

                draft = draft with { Race = request.Race };
            }
            else if (steps.Contains("race"))
            {
                // NDM Table 7-1/7-2 never mention race, and "Vampires pass their curse on to
                // Humans" (Vampire Rules.md:101) is the corpus's own precedent -- default to
                // human rather than rolling Table 2-1's race table, but still overridable like
                // any other NPC step via an explicit `request.Race` (handled above).
                draft = draft with
                {
                    Race = isVampire ? "human" : RandomTableRoll.Resolve(NpcGenerationContent.RaceTable, dice.Roll(100))
                };
            }

            if (draft.Race is not null && previousRace is not null && previousRace != draft.Race)
            {
                draft = MarkStale(draft, ["characteristics", "woundsFate", "career"],
                    "Choice Invalid due to Changes Re-roll or Reselect");
                draft = draft with { RandomTalents = [] };
            }

            Race? raceEnum = draft.Race is not null && TryParseRace(draft.Race, out var parsedRace) ? parsedRace : null;
            if (draft.Race is not null && raceEnum is null)
            {
                // Not this call's own override (that path already refused above) -- a stale/
                // tampered value round-tripped in `draft.Race` itself, which would otherwise just
                // silently no-op every race-gated step below forever.
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "unknown_race", $"'{draft.Race}' is not a playable race.", "race"));
            }

            // ---- 2.5. Vampire type (NDM:7-1) -- must resolve before characteristics/woundsFate
            // can key off the rolled bloodline's Table 7-2/7-3 columns -------------------------
            var previousBloodline = draft.Vampire?.Type;
            if (request.VampireType is not null)
            {
                if (!NpcGenerationContent.VampireBloodlineSlugs.Contains(request.VampireType))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "unknown_bloodline", $"'{request.VampireType}' is not a vampire bloodline.", "vampireType"));
                }

                draft = draft with { Vampire = new NpcVampireDto(request.VampireType, draft.Vampire?.BloodGifts ?? []) };
            }
            else if (isVampire && steps.Contains("vampireType"))
            {
                var typeEntries = await ProjectTableAsync(db, "NDM:7-1", null, ct);
                var seededError = RequireSeeded(typeEntries, "NDM:7-1", "vampire", "vampireType");
                if (seededError is not null)
                {
                    return TypedResults.BadRequest(seededError);
                }

                string bloodline;
                try
                {
                    bloodline = NpcGenerationContent.VampireBloodlineSlugFor(RandomTableRoll.Resolve(typeEntries, dice.Roll(100)));
                }
                catch (ArgumentOutOfRangeException)
                {
                    // A rolled result text this method's own name->slug map doesn't recognise is a
                    // corpus gap (NDM:7-1 seeded with an unexpected Type value), not a game outcome
                    // this request should crash 500 over.
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "table_not_seeded", "NDM:7-1's rolled result isn't a known vampire bloodline.", "vampireType"));
                }

                draft = draft with { Vampire = new NpcVampireDto(bloodline, draft.Vampire?.BloodGifts ?? []) };
            }

            if (draft.Vampire is not null && previousBloodline is not null && previousBloodline != draft.Vampire.Type)
            {
                // Same shape as the race block just above: an upstream reroll/override marks its
                // known downstream steps stale rather than leaving them silently out of sync.
                draft = MarkStale(draft, ["characteristics", "woundsFate", "vampireBloodGifts"],
                    "Choice Invalid due to Changes Re-roll or Reselect");
            }

            // Hand picks are validated against exactly what the dice could have produced -- one
            // source of truth (NpcStepOptions), loaded only when the request carries a pick.
            NpcStepOptionsDto? options = null;
            if (request.Characteristics is not null || request.Wounds is not null || request.Fate is not null
                || request.RandomTalents is not null || request.FreeAdvanceKey is not null)
            {
                // A career change in this same call (step 7) has to be in place before the Free
                // Advance pick is checked against its scheme.
                var careerForOptions = request.CareerSlug ?? draft.CareerSlug;
                var (loaded, optionsError) = await NpcStepOptions.LoadAsync(
                    db, draft.Race, isVampire ? draft.Vampire?.Type : null, careerForOptions, draft.StatBlockSlug, ct);
                if (optionsError is not null)
                {
                    return TypedResults.BadRequest(optionsError);
                }

                options = loaded;
            }

            // ---- 3. Characteristics ----------------------------------------------------------
            if (request.Characteristics is not null)
            {
                if (options!.Characteristics is null)
                {
                    return TypedResults.BadRequest(new ErrorEnvelope("invalid_characteristic", "Pick a race first.", "characteristics"));
                }

                var (profile, attacks, magic) = ProfileAndSecondaries(raceEnum!.Value, isVampire ? draft.Vampire : null);
                var characteristics = draft.Characteristics;
                var rolls = new Dictionary<string, int>(draft.CharacteristicRolls);
                foreach (var (key, value) in request.Characteristics)
                {
                    if (!options.Characteristics.TryGetValue(key, out var range) || value < range.Min || value > range.Max
                        || !Enum.TryParse<Characteristic>(key, out var characteristic))
                    {
                        return TypedResults.BadRequest(new ErrorEnvelope(
                            "invalid_characteristic",
                            range is null ? $"'{key}' is not a Main Profile characteristic." : $"{key} must be {range.Min}–{range.Max}.",
                            "characteristics"));
                    }

                    characteristics = SetCharacteristic(characteristics, characteristic, value);
                    rolls[key] = value - profile.MainProfileBases[characteristic];
                }

                characteristics = characteristics with
                {
                    SB = characteristics.S is { } s ? Characteristics.StrengthBonus(s) : null,
                    TB = characteristics.T is { } t ? Characteristics.ToughnessBonus(t) : null,
                    A = characteristics.A ?? attacks,
                    Mag = characteristics.Mag ?? magic,
                    IP = characteristics.IP ?? CharacteristicGeneration.InsanityPoints,
                    M = characteristics.M ?? profile.Movement,
                };
                draft = draft with { Characteristics = characteristics, CharacteristicRolls = rolls };
                // A partial pick leaves the step stale while any other value is outside this race's range.
                if (options.Characteristics.All(kv => Enum.TryParse<Characteristic>(kv.Key, out var c)
                        && GetCharacteristic(characteristics, c) is { } v && v >= kv.Value.Min && v <= kv.Value.Max))
                {
                    draft = ClearStale(draft, "characteristics");
                }
            }
            else if (raceEnum is not null && steps.Contains("characteristics"))
            {
                var (profile, attacks, magic) = ProfileAndSecondaries(raceEnum.Value, isVampire ? draft.Vampire : null);
                var rolled = CharacteristicGeneration.RollMainProfile(profile, dice);
                var characteristics = draft.Characteristics with
                {
                    WS = rolled[Characteristic.WS].Value,
                    BS = rolled[Characteristic.BS].Value,
                    S = rolled[Characteristic.S].Value,
                    T = rolled[Characteristic.T].Value,
                    Ag = rolled[Characteristic.Ag].Value,
                    Int = rolled[Characteristic.Int].Value,
                    WP = rolled[Characteristic.WP].Value,
                    Fel = rolled[Characteristic.Fel].Value,
                    SB = Characteristics.StrengthBonus(rolled[Characteristic.S].Value),
                    TB = Characteristics.ToughnessBonus(rolled[Characteristic.T].Value),
                    A = attacks,
                    Mag = magic,
                    IP = CharacteristicGeneration.InsanityPoints,
                    M = profile.Movement,
                };
                var rolls = rolled.ToDictionary(kv => kv.Key.ToString(), kv => kv.Value.Roll);
                draft = ClearStale(draft with { Characteristics = characteristics, CharacteristicRolls = rolls }, "characteristics");
            }

            // ---- 4. Wounds & Fate -------------------------------------------------------------
            if (request.Wounds is not null || request.Fate is not null)
            {
                if (request.Wounds is { } pickedWounds && (options!.Wounds is null || !options.Wounds.Contains(pickedWounds)))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope("invalid_wounds",
                        options!.Wounds is null ? "Pick a race first." : $"{pickedWounds} is not a Wounds result on this race's table.", "wounds"));
                }

                if (request.Fate is { } pickedFate && (options!.Fate is null || !options.Fate.Contains(pickedFate)))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope("invalid_fate",
                        options!.Fate is null ? "Pick a race first." : $"{pickedFate} is not a Fate Points result on this race's table.", "fate"));
                }

                draft = draft with
                {
                    Characteristics = draft.Characteristics with
                    {
                        W = request.Wounds ?? draft.Characteristics.W,
                        FP = request.Fate ?? draft.Characteristics.FP,
                    },
                };
                if (draft.Characteristics is { W: { } w, FP: { } fp } && options!.Wounds!.Contains(w) && options.Fate!.Contains(fp))
                {
                    draft = ClearStale(draft, "woundsFate");
                }
            }
            else if (raceEnum is not null && steps.Contains("woundsFate"))
            {
                if (isVampire && draft.Vampire is { } vampireForWounds)
                {
                    var vampireWoundsEntries = await ProjectTableAsync(db, "NDM:7-3", vampireForWounds.Type, ct);
                    var vampireSeededError = RequireSeeded(vampireWoundsEntries, "NDM:7-3", vampireForWounds.Type, "woundsFate");
                    if (vampireSeededError is not null)
                    {
                        return TypedResults.BadRequest(vampireSeededError);
                    }

                    if (!int.TryParse(RandomTableRoll.Resolve(vampireWoundsEntries, dice.Roll(10)), out var vampireWounds))
                    {
                        return TypedResults.BadRequest(new ErrorEnvelope(
                            "table_not_seeded", $"NDM:7-3's result for bloodline '{vampireForWounds.Type}' isn't a number.", "woundsFate"));
                    }

                    // Table 7-2: Fate Points fixed at 0 for every bloodline -- no WFRPCore:2-3
                    // roll for vampires (Vampire Rules.md:35, "beyond the favour of any Gods").
                    draft = ClearStale(draft with { Characteristics = draft.Characteristics with { W = vampireWounds, FP = 0 } }, "woundsFate");
                }
                else
                {
                    var woundsEntries = await ProjectTableAsync(db, "WFRPCore:2-2", draft.Race!, ct);
                    var fateEntries = await ProjectTableAsync(db, "WFRPCore:2-3", draft.Race!, ct);
                    var seededError = RequireSeeded(woundsEntries, "WFRPCore:2-2", draft.Race!, "woundsFate")
                        ?? RequireSeeded(fateEntries, "WFRPCore:2-3", draft.Race!, "woundsFate");
                    if (seededError is not null)
                    {
                        return TypedResults.BadRequest(seededError);
                    }

                    if (!int.TryParse(RandomTableRoll.Resolve(woundsEntries, dice.Roll(10)), out var wounds)
                        || !int.TryParse(RandomTableRoll.Resolve(fateEntries, dice.Roll(10)), out var fate))
                    {
                        return TypedResults.BadRequest(new ErrorEnvelope(
                            "table_not_seeded", $"WFRPCore:2-2/2-3's result for race '{draft.Race}' isn't a number.", "woundsFate"));
                    }

                    draft = ClearStale(draft with { Characteristics = draft.Characteristics with { W = wounds, FP = fate } }, "woundsFate");
                }
            }

            // ---- 5. Random talents --------------------------------------------------------
            if (request.RandomTalents is not null)
            {
                var legal = options!.RandomTalents.Select(t => t.Slug).ToHashSet();
                if (draft.Race is null || request.RandomTalents.Count != options.RandomTalentCount
                    || request.RandomTalents.Distinct().Count() != request.RandomTalents.Count
                    || !request.RandomTalents.All(legal.Contains))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope("invalid_random_talents",
                        draft.Race is null
                            ? "Pick a race first."
                            : $"Pick {options.RandomTalentCount} different talents from this race's Table 2-4.",
                        "randomTalents"));
                }

                draft = ClearStale(draft with { RandomTalents = [.. request.RandomTalents] }, "randomTalents");
            }
            else if (raceEnum is not null && steps.Contains("randomTalents"))
            {
                var count = RaceFacts.RandomTalentCount(raceEnum.Value);
                var entries = count > 0 ? await ProjectTableAsync(db, "WFRPCore:2-4", draft.Race!, ct) : [];
                if (count > 0)
                {
                    var seededError = RequireSeeded(entries, "WFRPCore:2-4", draft.Race!, "randomTalents");
                    if (seededError is not null)
                    {
                        return TypedResults.BadRequest(seededError);
                    }
                }

                var talents = new List<string>();
                for (var i = 0; i < count; i++)
                {
                    var name = RandomTableRoll.Resolve(entries, dice.Roll(100));
                    var talent = await db.Talents.FirstOrDefaultAsync(t => t.Name == name, ct);
                    // A rolled name with no matching Talent row is a corpus gap, not a request
                    // error -- the roll still happened and the other steps must not be lost.
                    if (talent is not null)
                    {
                        talents.Add(talent.Slug);
                    }
                }

                draft = ClearStale(draft with { RandomTalents = talents }, "randomTalents");
            }

            // ---- 6. Racial skills & talents -- automatic, no dice control ------------------
            if (raceEnum is not null)
            {
                var (skills, talents) = NpcGenerationContent.RacialGrantFor(raceEnum.Value);
                draft = draft with { RacialSkills = await EnrichSkillsAsync(db, skills, draft.Characteristics, ct), RacialTalents = talents };
            }

            // ---- 6b. Vampire Common Traits (Vampire Rules.md:88-97) -- trait talents are
            // automatic, no dice control, once the bloodline is known. Step 6 just above always
            // overwrites `RacialTalents` from a fresh `RacialGrantFor` (vampires are always race
            // "human", which grants none), so appending here is normally already a from-scratch
            // add -- but merge-by-slug (skip a trait already present) makes it correct even in the
            // edge case where this runs while `raceEnum` is null (step 6 skipped, so `RacialTalents`
            // is still whatever the caller's prior draft carried), instead of duplicating.
            // Blood Gifts need `NDM:7-4` dice, so they stay gated by the "vampireBloodGifts" step
            // like any other roll. -----------------------------------
            if (isVampire && draft.Vampire is { } vampireForTraits)
            {
                var existingTalentSlugs = new HashSet<string>(draft.RacialTalents.Select(t => t.TalentSlug));
                var newTraitTalents = NpcGenerationContent.VampireTraitTalentsFor(vampireForTraits.Type)
                    .Where(t => !existingTalentSlugs.Contains(t.TalentSlug));
                draft = draft with { RacialTalents = [.. draft.RacialTalents, .. newTraitTalents] };

                if (steps.Contains("vampireBloodGifts"))
                {
                    var ownColumn = await ProjectResultRefsAsync(db, "NDM:7-4", vampireForTraits.Type, ct);
                    var ownSeededError = RequireResultRefsSeeded(ownColumn, vampireForTraits.Type);
                    if (ownSeededError is not null)
                    {
                        return TypedResults.BadRequest(ownSeededError);
                    }

                    string ownGift;
                    try
                    {
                        ownGift = ResolveGiftRef(ownColumn, dice.Roll(10));
                    }
                    catch (InvalidOperationException)
                    {
                        return TypedResults.BadRequest(new ErrorEnvelope(
                            "table_not_seeded",
                            $"NDM:7-4's roll for bloodline '{vampireForTraits.Type}' didn't resolve to a Blood Gift.",
                            "vampireBloodGifts"));
                    }

                    var gifts = new List<string>(NpcGenerationContent.VampireFixedBloodGiftsFor(vampireForTraits.Type)) { ownGift };

                    // Independent Vampires additionally roll one Blood Gift from a uniformly-
                    // random OTHER bloodline's column (Vampire Rules.md:131). "If rolling and you
                    // get a duplicate Gift that cannot be taken more than once, roll again"
                    // (Vampire Rules.md:129) -- several NDM:7-4 columns share gift names (e.g.
                    // "Silvered Blood"), so retry with a freshly-rolled other column, bounded, an
                    // exhausted collision is astronomically unlikely and just accepted rather than
                    // looping forever.
                    if (vampireForTraits.Type == "independent")
                    {
                        const int maxRerollAttempts = 5;
                        var others = NpcGenerationContent.VampireBloodlineSlugs.Where(b => b != "independent").ToList();
                        string otherGift;
                        var attempt = 0;
                        while (true)
                        {
                            var otherBloodline = others[dice.Roll(others.Count) - 1];
                            var otherColumn = await ProjectResultRefsAsync(db, "NDM:7-4", otherBloodline, ct);
                            var otherSeededError = RequireResultRefsSeeded(otherColumn, otherBloodline);
                            if (otherSeededError is not null)
                            {
                                return TypedResults.BadRequest(otherSeededError);
                            }

                            try
                            {
                                otherGift = ResolveGiftRef(otherColumn, dice.Roll(10));
                            }
                            catch (InvalidOperationException)
                            {
                                return TypedResults.BadRequest(new ErrorEnvelope(
                                    "table_not_seeded",
                                    $"NDM:7-4's roll for bloodline '{otherBloodline}' didn't resolve to a Blood Gift.",
                                    "vampireBloodGifts"));
                            }

                            attempt++;
                            if (otherGift != ownGift || attempt >= maxRerollAttempts)
                            {
                                break;
                            }
                        }

                        gifts.Add(otherGift);
                    }

                    // `vampire.bloodGifts` is a SET (`character.v2.schema.json`: "the same gift
                    // twice is not a thing") -- Distinct() is a final safety net (e.g. a fixed gift
                    // coinciding with a rolled one), not the duplicate-avoidance mechanism itself;
                    // the Independent reroll above is what implements the book's "roll again" rule.
                    draft = ClearStale(
                        draft with { Vampire = vampireForTraits with { BloodGifts = [.. gifts.Distinct()] } },
                        "vampireBloodGifts");
                }
            }

            // ---- 7. Starting career ---------------------------------------------------------
            var careerChanged = false;
            if (request.CareerSlug is not null)
            {
                var career = await db.Careers.FirstOrDefaultAsync(c => c.Slug == request.CareerSlug, ct);
                var creature = career is null
                    ? await db.CreatureCareers.FirstOrDefaultAsync(c => c.Slug == request.CareerSlug, ct)
                    : null;
                if (career is null && creature is null)
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "career_not_found", $"No career with slug '{request.CareerSlug}'.", "careerSlug"));
                }

                var (slug, name, kind) = career is not null
                    ? (career.Slug, career.Name, CareerKindCareer)
                    : (creature!.Slug, creature.Name, CareerKindCreature);
                careerChanged = slug != draft.CareerSlug;
                draft = ClearStale(draft with { CareerSlug = slug, CareerName = name, CareerKind = kind }, "career");
            }
            else if (raceEnum is not null && steps.Contains("career"))
            {
                var entries = await ProjectTableAsync(db, "WFRPCore:2-5", draft.Race!, ct);
                var seededError = RequireSeeded(entries, "WFRPCore:2-5", draft.Race!, "career");
                if (seededError is not null)
                {
                    return TypedResults.BadRequest(seededError);
                }

                var name = RandomTableRoll.Resolve(entries, dice.Roll(100));
                var career = await db.Careers.FirstOrDefaultAsync(c => c.Name == name, ct);
                if (career is null)
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "career_not_found", $"Table 2-5 rolled '{name}', which has no matching career row.", "career"));
                }

                careerChanged = career.Slug != draft.CareerSlug;
                draft = ClearStale(
                    draft with { CareerSlug = career.Slug, CareerName = career.Name, CareerKind = CareerKindCareer, RolledCareerSlug = career.Slug },
                    "career");
            }

            // The career's kind is the server's to know, never the client's: a forged or missing
            // `careerKind` (a reopened saved NPC has none) is re-derived from the slug every call, and
            // a vampire-only career is refused however it arrived (picked, or already on the draft).
            if (draft.CareerSlug is not null)
            {
                var creature = await db.CreatureCareers.FirstOrDefaultAsync(c => c.Slug == draft.CareerSlug, ct);
                if (creature is { VampireOnly: true }
                    && !isVampire && !await NpcStepOptions.IsVampireAsync(db, null, draft.StatBlockSlug, ct))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "vampire_career_requires_vampire", $"Only a vampire may enter {creature.Name}.", "careerSlug"));
                }

                draft = draft with { CareerKind = creature is null ? CareerKindCareer : CareerKindCreature };
            }

            if (careerChanged)
            {
                // A new career's choice groups, Free Advance headroom and spent advances have
                // nothing to do with the old one's -- reset rather than carry a stale advance
                // total (bought against the previous career's scheme) forward silently.
                draft = draft with
                {
                    CareerChoiceGroups = [], UnresolvedGroupCount = 0, FreeAdvanceKey = null,
                    Advances = new Dictionary<string, int>(),
                };
            }

            // ---- 8. Career choice groups ------------------------------------------------------
            if (draft.CareerSlug is not null
                && (draft.CareerChoiceGroups.Count == 0 || steps.Contains("careerChoices")
                    || (request.CareerChoiceSelections?.Count ?? 0) > 0))
            {
                // A pick on one group keeps every earlier pick; a dice roll on this step re-rolls them all.
                var selections = steps.Contains("careerChoices")
                    ? new Dictionary<string, string>()
                    : draft.CareerChoiceGroups
                        .Where(g => g.ChosenSlug is not null && g.Options.Count > 1)
                        .ToDictionary(g => $"{g.Kind}:{g.GroupIndex}", g => g.ChosenSlug!);
                foreach (var (key, slug) in request.CareerChoiceSelections ?? new Dictionary<string, string>())
                {
                    selections[key] = slug;
                }
                // An NPC from a bestiary entry carries the entry's printed gear: its ordinary career
                // adds no trappings (2026-11-18). A creature career is an add-on and keeps its own.
                var careerTrappings = draft.StatBlockSlug is null;
                if (!careerTrappings)
                {
                    selections = selections.Where(s => !s.Key.StartsWith("trapping:", StringComparison.Ordinal)).ToDictionary();
                }
                var resolution = await ResolveCareerChoicesAsync(
                    db, draft.CareerSlug, selections, draft.Characteristics,
                    steps.Contains("careerChoices") ? dice : null, ct, careerTrappings);
                if (resolution.Error is not null)
                {
                    return TypedResults.BadRequest(resolution.Error);
                }

                draft = ClearStale(
                    draft with { CareerChoiceGroups = resolution.Groups!, UnresolvedGroupCount = resolution.UnresolvedCount },
                    "careerChoices");
            }

            // ---- 9. Free Advance --------------------------------------------------------------
            // `steps` already contains "freeAdvance" for `RandomiseAll` too (it expands to
            // `AllSteps`), so the two can't be told apart from `steps` alone -- only a single
            // explicit step request refuses on failure; a `RandomiseAll` batch degrades instead of
            // discarding every other step it already rolled over one career's tight scheme.
            var explicitFreeAdvanceRoll = !request.RandomiseAll && (request.Steps?.Contains("freeAdvance") ?? false);
            // A creature career's advances are a flat bonus (data-model.md §1.6): no Free Advance, no
            // advance-count spend -- its own advances are the whole of `Advances`.
            var creatureCareer = draft.CareerKind == CareerKindCreature;
            if (request.FreeAdvanceKey is not null)
            {
                if (draft.CareerSlug is null || !options!.FreeAdvanceKeys.Contains(request.FreeAdvanceKey))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope("invalid_free_advance",
                        draft.CareerSlug is null
                            ? "Pick a career first."
                            : $"{request.FreeAdvanceKey} has no Free Advance headroom in {draft.CareerSlug}'s advance scheme.",
                        "freeAdvanceKey"));
                }

                // The advance-count block below re-merges `Advances` from this key.
                draft = draft with { FreeAdvanceKey = request.FreeAdvanceKey };
            }
            else if (!creatureCareer && draft.CareerSlug is not null && draft.FreeAdvanceKey is null
                && (steps.Contains("freeAdvance") || request.RandomiseAll))
            {
                var scheme = await BuildCareerSchemeAsync(db, draft.CareerSlug, ct);
                var key = scheme is null ? null : PickFreeAdvanceKey(scheme);
                if (key is null)
                {
                    if (explicitFreeAdvanceRoll)
                    {
                        return TypedResults.BadRequest(new ErrorEnvelope(
                            "no_free_advance_available",
                            $"No characteristic in {draft.CareerSlug}'s advance scheme has headroom for a Free Advance.",
                            "freeAdvance"));
                    }
                }
                else
                {
                    var careerType = await db.Careers.Where(c => c.Slug == draft.CareerSlug)
                        .Select(c => c.Type).FirstOrDefaultAsync(ct);
                    var tier = careerType == "Advanced" ? CareerTier.Advanced : CareerTier.Basic;
                    var state = AdvancementState.AtCreation(draft.CareerSlug, tier, scheme!);
                    var outcome = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(key.Value, AlreadyUsed: false));
                    if (outcome.IsSuccess)
                    {
                        draft = draft with { FreeAdvanceKey = key.Value.ToString() };
                    }
                    else if (explicitFreeAdvanceRoll)
                    {
                        return TypedResults.BadRequest(new ErrorEnvelope(
                            outcome.Refusal!.Code, outcome.Refusal.Message, outcome.Refusal.Field));
                    }
                }
            }

            // ---- NPC advance-count spend (not one of the nine steps, but this story's own
            // "advance-count input drives NpcAdvanceSpending.Spend server-side" rule) -----------
            // Clamped, never echoed back negative -- a negative count has no legal meaning and
            // NpcAdvanceSpending.Spend would otherwise just silently spend nothing while the
            // negative number itself sat in the draft forever.
            var advanceCount = Math.Max(0, request.AdvanceCount ?? draft.AdvanceCount);
            draft = draft with { AdvanceCount = advanceCount };
            var hasFreeAdvanceKey = draft.FreeAdvanceKey is not null;
            var parsedFreeKey = default(AdvanceKey);
            if (hasFreeAdvanceKey && !TryParseAdvanceKey(draft.FreeAdvanceKey!, out parsedFreeKey))
            {
                return TypedResults.BadRequest(new ErrorEnvelope(
                    "invalid_free_advance_key", $"'{draft.FreeAdvanceKey}' is not an advanceable characteristic.", "freeAdvanceKey"));
            }

            if (creatureCareer)
            {
                draft = draft with
                {
                    FreeAdvanceKey = null,
                    Advances = await CreatureCareerProjection.AdvancesAsync(db, draft.CareerSlug!, ct) ?? new Dictionary<string, int>(),
                };
            }
            else if (draft.CareerSlug is not null && advanceCount > 0)
            {
                var scheme = await BuildCareerSchemeAsync(db, draft.CareerSlug, ct);
                if (scheme is not null)
                {
                    // ponytail: spent against the full scheme, independent of the Free Advance
                    // headroom it already consumed on the same key -- NpcAdvanceSpending.Spend
                    // (story 16) has no parameter for "already consumed" and this convenience
                    // path never touches the xp ledger, so a merge here would be reinventing the
                    // purchase engine. Upgrade path: route through AdvancementEngine.Advance per
                    // step once the NPC maker needs exact scheme-headroom accounting.
                    var spend = NpcAdvanceSpending.Spend(scheme, advanceCount);
                    var advances = spend.ToDictionary(kv => kv.Key.ToString(), kv => kv.Value);
                    if (draft.FreeAdvanceKey is not null)
                    {
                        advances[draft.FreeAdvanceKey] = advances.GetValueOrDefault(draft.FreeAdvanceKey) + AdvanceKeys.StepFor(parsedFreeKey);
                    }

                    draft = draft with { Advances = advances };
                }
            }
            else if (draft.FreeAdvanceKey is not null)
            {
                draft = draft with { Advances = new Dictionary<string, int> { [draft.FreeAdvanceKey] = AdvanceKeys.StepFor(parsedFreeKey) } };
            }

            // ---- Shallya's Mercy -- offered, never applied automatically (EXPERIENCE.md) ------
            if (request.AcceptShallyaMercyCharacteristic is not null
                && draft.PendingShallyaMercyOffer?.Characteristic == request.AcceptShallyaMercyCharacteristic
                && !draft.ShallyaMercyUsed)
            {
                if (!Enum.TryParse<Characteristic>(request.AcceptShallyaMercyCharacteristic, out var characteristic))
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "invalid_characteristic",
                        $"'{request.AcceptShallyaMercyCharacteristic}' is not a characteristic.",
                        "acceptShallyaMercyCharacteristic"));
                }

                var replacement = draft.PendingShallyaMercyOffer.ReplacementValue;
                var updatedCharacteristics = SetCharacteristic(draft.Characteristics, characteristic, replacement);
                // SB/TB are derived from S/T (`Characteristics step` above computes them the same
                // way) and go stale the moment Shallya's Mercy replaces either -- recompute rather
                // than leave the old bonus sitting against the new characteristic.
                updatedCharacteristics = characteristic switch
                {
                    Characteristic.S => updatedCharacteristics with { SB = WFRP.Rules.Derived.Characteristics.StrengthBonus(replacement) },
                    Characteristic.T => updatedCharacteristics with { TB = WFRP.Rules.Derived.Characteristics.ToughnessBonus(replacement) },
                    _ => updatedCharacteristics,
                };

                draft = draft with
                {
                    Characteristics = updatedCharacteristics,
                    ShallyaMercyUsed = true,
                    PendingShallyaMercyOffer = null,
                };
            }

            // Vampires never get Shallya's Mercy (Vampire Rules.md:35, "beyond the favour of any
            // Gods") -- the vampire branch just never calls `FindBestShallyaMercyOffer`, rather
            // than threading `CharacterKind.Vampire` through it; simpler, and `ShallyaMercy.Offer`
            // already enforces the same guarantee structurally if it were called.
            draft = draft with
            {
                PendingShallyaMercyOffer = draft.ShallyaMercyUsed || isVampire ? null : FindBestShallyaMercyOffer(draft)
            };

            var entry = draft.StatBlockSlug is null ? null : await StatBlockDetails.LoadIgnoringFilterAsync(db, draft.StatBlockSlug, ct);
            var entrySource = $"statblock:{draft.StatBlockSlug}";
            List<NpcTalentDto> entryTalents = entry is null ? [] : [.. entry.Talents.Select(t => new NpcTalentDto(t.Slug, 1, entrySource))];
            var heldTalents = DraftProfile.HeldTalents(draft.RacialTalents, draft.RandomTalents, draft.CareerChoiceGroups, entryTalents).ToList();
            var current = await DraftProfile.CurrentAsync(db, draft.Characteristics, draft.Advances, heldTalents, ct);
            var totals = await DraftTestTotals.ComputeAsync(
                db, current, draft.RandomTalents, draft.RacialSkills, draft.RacialTalents, draft.CareerChoiceGroups,
                entry is null ? [] : [.. entry.Skills.Select(x => new NpcSkillDto(x.Slug, x.Specialisation, x.Mastery, entrySource, x.Characteristic))],
                entryTalents,
                entry is null ? [] : [.. entry.SpecialRules.Select(x => x.Slug)],
                ct);
            draft = draft with
            {
                RacialSkills = totals.RacialSkills, CareerChoiceGroups = totals.CareerChoiceGroups, TalentLines = totals.TalentLines,
                Current = current,
                Profile = await DraftProfile.RowsAsync(db, draft.Race, draft.Characteristics, draft.Advances, heldTalents, draft.CareerSlug, ct),
                CareerEquipment = await DraftEquipment.BuildAsync(db, totals.CareerChoiceGroups, current.SB, ct),
                Entry = entry is null ? null : new NpcEntryContentDto(
                    totals.EntrySkills, entryTalents,
                    // The entry's weapon damage follows the NPC's own SB (a creature career can raise S).
                    [.. entry.Weapons.Select(w => current.SB is int sb ? w with { Damage = Damage.EvaluateDamageFormula(w.DamageFormula, sb) } : w)],
                    entry.Armour, entry.Trappings,
                    [.. entry.SpecialRules.Select(x => x with { Lines = totals.SpecialRuleLines.GetValueOrDefault(x.Slug, x.Lines) })],
                    entry.Lores, entry.Spells),
            };
            draft = draft with
            {
                RuleTexts = await RuleTextsAsync(
                    db,
                    draft.RacialSkills.Select(s => s.SkillSlug).Concat(draft.Entry?.Skills.Select(s => s.SkillSlug) ?? []),
                    draft.RacialTalents.Select(t => t.TalentSlug).Concat(draft.RandomTalents)
                        .Concat(draft.Entry?.Talents.Select(t => t.TalentSlug) ?? []),
                    draft.CareerChoiceGroups,
                    ct),
            };

            return TypedResults.Ok(draft);
        }).RequireRateLimiting("generation");
    }

    /// <summary>Name + rule text keyed <c>"skill:{slug}"</c>/<c>"talent:{slug}"</c> for the given slugs plus every
    /// skill/talent career-choice option --
    /// shared by the NPC and PC generate endpoints (AD-13 enrichment; ignores the book filter like any
    /// lookup of what a draft already names).</summary>
    internal static async Task<IReadOnlyDictionary<string, NpcRuleTextDto>> RuleTextsAsync(
        RulesDbContext db, IEnumerable<string> skillSlugList, IEnumerable<string> talentSlugList,
        IReadOnlyList<NpcChoiceGroupDto> careerChoiceGroups, CancellationToken ct)
    {
        IEnumerable<string> Options(string kind) =>
            careerChoiceGroups.Where(g => g.Kind == kind).SelectMany(g => g.Options.Select(o => o.Slug));
        var skillSlugs = skillSlugList.Concat(Options("skill")).ToHashSet();
        var talentSlugs = talentSlugList.Concat(Options("talent")).ToHashSet();

        var skills = await db.Skills.IgnoreQueryFilters().AsNoTracking()
            .Where(s => skillSlugs.Contains(s.Slug)).Select(s => new { s.Slug, s.Name, s.Description }).ToListAsync(ct);
        var talents = await db.Talents.IgnoreQueryFilters().AsNoTracking()
            .Where(t => talentSlugs.Contains(t.Slug)).Select(t => new { t.Slug, t.Name, t.Description }).ToListAsync(ct);

        return skills.Select(s => KeyValuePair.Create($"skill:{s.Slug}", new NpcRuleTextDto(s.Name, s.Description)))
            .Concat(talents.Select(t => KeyValuePair.Create($"talent:{t.Slug}", new NpcRuleTextDto(t.Name, t.Description))))
            .ToDictionary();
    }

    // ---- Choice groups ---------------------------------------------------------------------

    private sealed record ChoiceResolution(
        List<NpcChoiceGroupDto>? Groups, int UnresolvedCount, ErrorEnvelope? Error);

    private static async Task<ChoiceResolution> ResolveCareerChoicesAsync(
        RulesDbContext db, string careerSlug, IReadOnlyDictionary<string, string>? selections,
        NpcCharacteristicsDto characteristics, WFRP.Rules.Dice.IDieSource? randomiseWith, CancellationToken ct,
        bool careerTrappings = true)
    {
        var careerSpecs = await CareerChoiceSpecsAsync(db, careerSlug, ct);
        var specs = careerSpecs is null
            ? await CreatureCareerProjection.ChoiceSpecsAsync(db, careerSlug, ct)
            : careerTrappings ? careerSpecs : [.. careerSpecs.Where(s => s.Kind != "trapping")];
        if (specs is null)
        {
            return new ChoiceResolution(null, 0, new ErrorEnvelope("career_not_found", $"No career with slug '{careerSlug}'.", "careerSlug"));
        }

        selections ??= new Dictionary<string, string>();

        // Refuse the whole call on a pick outside its group's alternatives -- the I/O matrix's
        // own words: "same shape as ChoiceGroupResolution's existing rule". The core function
        // itself only falls through to unresolved on a bad pick (never invents one); the API
        // boundary is what turns that into a refusal instead of a silent drop.
        foreach (var (key, slug) in selections)
        {
            var parts = key.Split(':', 2);
            if (parts.Length != 2 || !int.TryParse(parts[1], out var groupIndex))
            {
                return new ChoiceResolution(null, 0, new ErrorEnvelope(
                    "invalid_choice_key", $"'{key}' is not a valid \"kind:groupIndex\" selection key.",
                    $"careerChoiceSelections.{key}"));
            }

            var spec = specs.FirstOrDefault(s => s.Kind == parts[0] && s.GroupIndex == groupIndex);
            if (spec.Options is null || !spec.Options.Any(o => o.Key == slug))
            {
                return new ChoiceResolution(null, 0, new ErrorEnvelope(
                    "choice_not_in_group", $"'{slug}' is not an alternative in {key}.", $"careerChoiceSelections.{key}"));
            }
        }

        var resolvedGroups = new List<NpcChoiceGroupDto>();
        var unresolvedCount = 0;
        foreach (var spec in specs)
        {
            var groupKey = $"{spec.Kind}:{spec.GroupIndex}";
            var explicitForThis = selections.TryGetValue(groupKey, out var picked)
                ? new Dictionary<int, string> { [spec.GroupIndex] = picked }
                : null;

            var ruleGroup = new ChoiceGroup(spec.GroupIndex, [.. spec.Options.Select(o => o.Key)]);
            var resolved = ChoiceGroupResolution.Resolve([ruleGroup], explicitForThis, randomiseWith);
            var chosen = resolved[spec.GroupIndex];
            if (chosen is null)
            {
                unresolvedCount++;
            }

            // A chosen career skill always starts at mastery 0 (`toCharacterDocument`'s own rule)
            // -- the target number the live preview wants is just the base characteristic value.
            int? chosenEffectiveValue = null;
            if (spec.Kind == "skill" && chosen is not null)
            {
                var chosenOption = spec.Options.FirstOrDefault(o => o.Key == chosen);
                if (chosenOption?.Characteristic is { } charKey
                    && Enum.TryParse<Characteristic>(charKey, out var chosenCharacteristic))
                {
                    var baseValue = GetCharacteristic(characteristics, chosenCharacteristic);
                    chosenEffectiveValue = baseValue is null ? null : WFRP.Rules.Derived.Characteristics.EffectiveSkillValue(baseValue.Value, 0);
                }
            }

            resolvedGroups.Add(new NpcChoiceGroupDto(spec.Kind, spec.GroupIndex, spec.Options, chosen, chosenEffectiveValue));
        }

        return new ChoiceResolution(resolvedGroups, unresolvedCount, null);
    }

    internal static async Task<List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>?> CareerChoiceSpecsAsync(
        RulesDbContext db, string careerSlug, CancellationToken ct, bool ignoreBookFilter = false)
    {
        var career = await (ignoreBookFilter ? db.Careers.IgnoreQueryFilters() : db.Careers)
            .Include(c => c.SkillOptions).ThenInclude(o => o.Skill)
            .Include(c => c.TalentOptions).ThenInclude(o => o.Talent)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Trapping)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Weapon)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Armour)
            .FirstOrDefaultAsync(c => c.Slug == careerSlug, ct);
        if (career is null)
        {
            return null;
        }

        var specs = new List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>();

        specs.AddRange(career.SkillOptions.GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "skill", GroupIndex: g.Key,
            Options: g.Select(o => new NpcChoiceGroupOptionDto(
                o.Skill.Slug, o.Specialisation is null ? o.Skill.Name : $"{o.Skill.Name} ({o.Specialisation})",
                o.Skill.Characteristic, o.Specialisation)).ToList())));

        specs.AddRange(await TalentSpecsAsync(
            db, career.TalentOptions.Select(o => (o.GroupIndex, o.Talent, o.WildcardFamily, o.WildcardCount)), ct, ignoreBookFilter));

        // Every trapping option is offered (2026-11-17), linked or not: its text is its identity.
        specs.AddRange(career.TrappingOptions.GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "trapping", GroupIndex: g.Key,
            Options: g.Select(o => CreatureCareerProjection.TrappingOption(o.Text, o.Items, o.Remainder, o.Quantity)).ToList())));

        return specs;
    }

    /// <summary>Talent choice groups from option rows. A wildcard ("any two Specialist Weapon Group
    /// talents") offers every talent in its family -- the talents whose slug starts with
    /// <c>{family}-</c>. A group that is only a wildcard of count N becomes N groups with the same
    /// candidates; the extra ones take indices after the career's highest, so existing picks keep
    /// their keys. A choose-N-from row (no talent, no family) is still left out.</summary>
    internal static async Task<List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>> TalentSpecsAsync(
        RulesDbContext db, IEnumerable<(int GroupIndex, WFRP.Api.Data.Rules.Entities.Talent? Talent, string? WildcardFamily, int? WildcardCount)> rows,
        CancellationToken ct, bool ignoreBookFilter = false)
    {
        var groups = rows.GroupBy(r => r.GroupIndex).OrderBy(g => g.Key).ToList();
        var nextIndex = groups.Count == 0 ? 0 : groups.Max(g => g.Key) + 1;
        var specs = new List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>();
        foreach (var group in groups)
        {
            var options = new List<NpcChoiceGroupOptionDto>();
            foreach (var row in group)
            {
                if (row.Talent is { } talent)
                {
                    options.Add(new NpcChoiceGroupOptionDto(talent.Slug, talent.Name));
                }
                else if (row.WildcardFamily is { } family)
                {
                    options.AddRange(await (ignoreBookFilter ? db.Talents.IgnoreQueryFilters() : db.Talents).Where(t => t.Slug.StartsWith(family + "-"))
                        .OrderBy(t => t.Name).Select(t => new NpcChoiceGroupOptionDto(t.Slug, t.Name)).ToListAsync(ct));
                }
            }

            if (options.Count == 0)
            {
                continue;
            }

            specs.Add(("talent", group.Key, options));
            var copies = group.Count() == 1 ? (group.Single().WildcardCount ?? 1) : 1;
            for (var i = 1; i < copies; i++)
            {
                specs.Add(("talent", nextIndex++, options));
            }
        }

        return specs;
    }

    private const string CareerKindCareer = "career";
    private const string CareerKindCreature = "creature-career";

    // ---- Career scheme / Free Advance ------------------------------------------------------

    internal static async Task<CareerScheme?> BuildCareerSchemeAsync(RulesDbContext db, string careerSlug, CancellationToken ct)
    {
        var advances = await db.CareerAdvances
            .Where(a => a.Career.Slug == careerSlug)
            .Select(a => new { a.Stat, a.Value })
            .ToListAsync(ct);

        if (advances.Count == 0)
        {
            return null;
        }

        var ceilings = new Dictionary<AdvanceKey, int>();
        foreach (var a in advances)
        {
            if (Enum.TryParse<AdvanceKey>(a.Stat, out var key))
            {
                ceilings[key] = a.Value;
            }
        }

        return new CareerScheme(ceilings);
    }

    private static AdvanceKey? PickFreeAdvanceKey(CareerScheme scheme)
    {
        foreach (var key in Enum.GetValues<AdvanceKey>())
        {
            if (scheme.CeilingFor(key) >= AdvanceKeys.StepFor(key))
            {
                return key;
            }
        }

        return null;
    }

    /// <summary>The Main Profile bases and fixed A/Mag a characteristics roll (or pick) uses --
    /// the bloodline's NDM Table 7-2 column for a vampire, Table 2-1 otherwise.</summary>
    private static (RaceCharacteristicsProfile Profile, int Attacks, int Magic) ProfileAndSecondaries(
        Race race, NpcVampireDto? vampire)
    {
        if (vampire is null)
        {
            return (NpcGenerationContent.ProfileFor(race), CharacteristicGeneration.Attacks, CharacteristicGeneration.Magic);
        }

        var (attacks, magic) = NpcGenerationContent.VampireSecondaryFor(vampire.Type);
        return (NpcGenerationContent.VampireProfileFor(vampire.Type), attacks, magic);
    }

    // ---- Shallya's Mercy --------------------------------------------------------------------

    private static NpcShallyaMercyOfferDto? FindBestShallyaMercyOffer(NpcDraftDto draft)
    {
        int? bestRoll = null;
        NpcShallyaMercyOfferDto? best = null;

        foreach (var (key, roll) in draft.CharacteristicRolls)
        {
            // `CharacteristicRolls` round-trips through the client with the rest of the draft --
            // an unparseable or secondary-characteristic key (never legitimately written here by
            // the Characteristics step, which only ever rolls the eight Main Profile keys) used to
            // silently fall back to a current value of 0 and offer Shallya's Mercy against a
            // fabricated racial base. Skip it instead: it is not a real Main Profile roll to offer
            // against, not a request this call needs to refuse over.
            if (!Enum.TryParse<Characteristic>(key, out var characteristic))
            {
                continue;
            }

            var currentValue = GetCharacteristic(draft.Characteristics, characteristic);
            if (currentValue is null)
            {
                continue;
            }

            var racialBase = currentValue.Value - roll;
            var offer = ShallyaMercy.Offer(CharacterKind.Standard, characteristic, racialBase, roll, alreadyUsed: false);
            if (offer.IsSuccess && (bestRoll is null || roll < bestRoll))
            {
                bestRoll = roll;
                best = new NpcShallyaMercyOfferDto(key, offer.Value.OriginalValue, offer.Value.ReplacementValue);
            }
        }

        return best;
    }

    private static int? GetCharacteristic(NpcCharacteristicsDto c, Characteristic characteristic) => characteristic switch
    {
        Characteristic.WS => c.WS,
        Characteristic.BS => c.BS,
        Characteristic.S => c.S,
        Characteristic.T => c.T,
        Characteristic.Ag => c.Ag,
        Characteristic.Int => c.Int,
        Characteristic.WP => c.WP,
        Characteristic.Fel => c.Fel,
        _ => null,
    };

    private static NpcCharacteristicsDto SetCharacteristic(NpcCharacteristicsDto c, Characteristic characteristic, int value) => characteristic switch
    {
        Characteristic.WS => c with { WS = value },
        Characteristic.BS => c with { BS = value },
        Characteristic.S => c with { S = value },
        Characteristic.T => c with { T = value },
        Characteristic.Ag => c with { Ag = value },
        Characteristic.Int => c with { Int = value },
        Characteristic.WP => c with { WP = value },
        Characteristic.Fel => c with { Fel = value },
        _ => c,
    };

    // ---- Table projection / staleness / misc -----------------------------------------------

    internal static async Task<IReadOnlyList<WFRP.Rules.Generation.RandomTableEntry>> ProjectTableAsync(
        RulesDbContext db, string tableCode, string? columnKey, CancellationToken ct) =>
        await db.RandomTableEntries
            .Where(e => e.Table.Code == tableCode && e.ColumnKey == columnKey)
            .OrderBy(e => e.RollMin)
            .Select(e => new WFRP.Rules.Generation.RandomTableEntry(e.RollMin, e.RollMax, e.Result))
            .ToListAsync(ct);

    /// <summary>An un-seeded race column is a corpus gap, not a game outcome --
    /// <see cref="RandomTableRoll.Resolve"/> would otherwise throw <see cref="InvalidOperationException"/>
    /// unguarded for every roll against it.</summary>
    private static ErrorEnvelope? RequireSeeded(
        IReadOnlyList<WFRP.Rules.Generation.RandomTableEntry> entries, string tableCode, string race, string field) =>
        entries.Count == 0
            ? new ErrorEnvelope("table_not_seeded", $"No {tableCode} entries are seeded for race '{race}'.", field)
            : null;

    // ---- NDM:7-4 Blood Gifts -- resolved by resultRef, not by name lookup -------------------
    // `WFRP.Rules.Generation.RandomTableEntry` only carries `Result` (display text); `NDM:7-4`'s
    // `resultRef` already holds the resolved `blood_gift` slug (the ingest's `name_to_slug`
    // wiring), and no `BloodGift` DbSet exists in `RulesDbContext` to re-resolve a name against
    // even if we wanted to (`CharacterReferenceValidator`'s own note -- not ingested there yet).
    // So this reads `RandomTableEntry.ResultRef` straight off the row instead of going through
    // `RandomTableRoll`/`ProjectTableAsync`.

    private static async Task<IReadOnlyList<(int RollMin, int RollMax, string? ResultRef)>> ProjectResultRefsAsync(
        RulesDbContext db, string tableCode, string columnKey, CancellationToken ct)
    {
        var rows = await db.RandomTableEntries
            .Where(e => e.Table.Code == tableCode && e.ColumnKey == columnKey)
            .OrderBy(e => e.RollMin)
            .Select(e => new { e.RollMin, e.RollMax, e.ResultRef })
            .ToListAsync(ct);

        return [.. rows.Select(r => (r.RollMin, r.RollMax, r.ResultRef))];
    }

    private static ErrorEnvelope? RequireResultRefsSeeded(
        IReadOnlyList<(int RollMin, int RollMax, string? ResultRef)> entries, string bloodline) =>
        entries.Count == 0
            ? new ErrorEnvelope("table_not_seeded", $"No NDM:7-4 entries are seeded for bloodline '{bloodline}'.", "vampireBloodGifts")
            : null;

    /// <summary>Same "throws rather than refuses" philosophy as <see cref="RandomTableRoll.Resolve"/>:
    /// a roll matching no entry, or an entry whose resultRef is still null, is a corpus gap the
    /// ingest's own `assert_result_refs_resolve` build check is supposed to make impossible for a
    /// shipped corpus -- not a game outcome this request should have to handle gracefully.</summary>
    private static string ResolveGiftRef(IReadOnlyList<(int RollMin, int RollMax, string? ResultRef)> entries, int roll)
    {
        foreach (var (rollMin, rollMax, resultRef) in entries)
        {
            if (roll >= rollMin && roll <= rollMax)
            {
                return resultRef ?? throw new InvalidOperationException(
                    $"NDM:7-4 roll {roll} matched an entry with no resultRef -- corpus gap.");
            }
        }

        throw new InvalidOperationException($"Roll {roll} matches no entry in this table.");
    }

    private static bool TryParseAdvanceKey(string value, out AdvanceKey key) => Enum.TryParse(value, out key);

    /// <summary>Fills in <see cref="NpcSkillDto.Characteristic"/>/<see cref="NpcSkillDto.EffectiveValue"/>
    /// on the racial-grant skills <c>NpcGenerationContent</c> hands back with neither -- one DB
    /// round trip for the skills' characteristics, then the same <c>Characteristics.EffectiveSkillValue</c>
    /// call <c>RulesEnrichment.cs</c> uses for a stat block's skills (AD-13: assembled here, never
    /// calculated here).</summary>
    private static async Task<IReadOnlyList<NpcSkillDto>> EnrichSkillsAsync(
        RulesDbContext db, IReadOnlyList<NpcSkillDto> skills, NpcCharacteristicsDto characteristics, CancellationToken ct)
    {
        if (skills.Count == 0)
        {
            return skills;
        }

        var slugs = skills.Select(s => s.SkillSlug).Distinct().ToList();
        var characteristicBySlug = await db.Skills
            .Where(s => slugs.Contains(s.Slug))
            .Select(s => new { s.Slug, s.Characteristic })
            .ToDictionaryAsync(s => s.Slug, s => s.Characteristic, ct);

        return [.. skills.Select(s =>
        {
            if (!characteristicBySlug.TryGetValue(s.SkillSlug, out var charKey)
                || !Enum.TryParse<Characteristic>(charKey, out var characteristic))
            {
                return s;
            }

            var baseValue = GetCharacteristic(characteristics, characteristic);
            var effectiveValue = baseValue is null ? null : (int?)WFRP.Rules.Derived.Characteristics.EffectiveSkillValue(baseValue.Value, s.Mastery);
            return s with { Characteristic = charKey, EffectiveValue = effectiveValue };
        })];
    }

    internal static bool TryParseRace(string slug, out Race race)
    {
        switch (slug)
        {
            case "human": race = Race.Human; return true;
            case "halfling": race = Race.Halfling; return true;
            case "dwarf": race = Race.Dwarf; return true;
            case "wood-elf": race = Race.WoodElf; return true;
            default: race = default; return false;
        }
    }

    private static NpcDraftDto MarkStale(NpcDraftDto draft, IEnumerable<string> keys, string reason)
    {
        var stale = new HashSet<string>(draft.StaleSteps);
        var reasons = new Dictionary<string, string>(draft.StaleReasons);
        foreach (var key in keys)
        {
            stale.Add(key);
            reasons[key] = reason;
        }

        return draft with { StaleSteps = [.. stale], StaleReasons = reasons };
    }

    private static NpcDraftDto ClearStale(NpcDraftDto draft, string key)
    {
        if (!draft.StaleSteps.Contains(key))
        {
            return draft;
        }

        return draft with
        {
            StaleSteps = [.. draft.StaleSteps.Where(s => s != key)],
            StaleReasons = draft.StaleReasons.Where(kv => kv.Key != key).ToDictionary(kv => kv.Key, kv => kv.Value),
        };
    }

    private static NpcDraftDto EmptyDraft() => new(
        Sex: null,
        Race: null,
        Characteristics: new NpcCharacteristicsDto(null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null),
        CharacteristicRolls: new Dictionary<string, int>(),
        RandomTalents: [],
        RacialSkills: [],
        RacialTalents: [],
        CareerSlug: null,
        CareerName: null,
        RolledCareerSlug: null,
        CareerChoiceGroups: [],
        UnresolvedGroupCount: 0,
        FreeAdvanceKey: null,
        ShallyaMercyUsed: false,
        PendingShallyaMercyOffer: null,
        AdvanceCount: 0,
        Advances: new Dictionary<string, int>(),
        StaleSteps: [],
        StaleReasons: new Dictionary<string, string>(),
        Vampire: null);
}
