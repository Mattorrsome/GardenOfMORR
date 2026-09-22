using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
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
    string Characteristic = "", int? EffectiveValue = null);

public sealed record NpcTalentDto(string TalentSlug, int Times, string Source);

/// <summary><c>Characteristic</c> is the skill's own (only meaningful for <c>Kind: "skill"</c>
/// groups); it rides along on every option, free, since <c>ResolveCareerChoicesAsync</c> already
/// has <c>o.Skill.Characteristic</c> loaded via the existing <c>Include</c>.</summary>
public sealed record NpcChoiceGroupOptionDto(string Slug, string Label, string? Characteristic = null);

/// <summary>One career choice group, projected fresh from the current career every time the
/// career changes. <c>Kind</c> plus <c>GroupIndex</c> is the group's identity on the wire, because
/// `CareerSkillOption`/`CareerTalentOption`/`CareerTrappingOption` each restart their own
/// `GroupIndex` at zero (data-model.md §1.2) -- a bare int would collide across the three.
/// <c>ChosenEffectiveValue</c> is the chosen skill's target number (base characteristic + 0
/// mastery, since a career-granted skill pick always starts at mastery 0) -- null for a talent/
/// trapping group or an unresolved skill group.</summary>
public sealed record NpcChoiceGroupDto(
    string Kind, int GroupIndex, IReadOnlyList<NpcChoiceGroupOptionDto> Options, string? ChosenSlug,
    int? ChosenEffectiveValue = null);

public sealed record NpcShallyaMercyOfferDto(string Characteristic, int OriginalValue, int ReplacementValue);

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
    IReadOnlyDictionary<string, string> StaleReasons);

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
    string? AcceptShallyaMercyCharacteristic);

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
        ["sex", "race", "characteristics", "woundsFate", "randomTalents", "career", "careerChoices", "freeAdvance"];

    public static void MapNpcGenerationEndpoints(this IEndpointRouteBuilder app)
    {
        // Compute/DB-heavy, same as every other rules-writing endpoint (CharacterEndpoints,
        // SettingsEndpoints) -- an anonymous caller has no business spending roll/DB budget here.
        var npcs = app.MapGroup("/api/npcs").RequireAuthorization();

        npcs.MapPost("/generate", async Task<Results<Ok<NpcDraftDto>, BadRequest<ErrorEnvelope>>>
            (NpcGenerateRequest request, RulesDbContext db, CancellationToken ct) =>
        {
            var draft = request.Draft ?? EmptyDraft();
            var dice = new RandomDieSource();
            var steps = new HashSet<string>(request.RandomiseAll ? AllSteps : request.Steps ?? []);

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
                draft = draft with { Race = RandomTableRoll.Resolve(NpcGenerationContent.RaceTable, dice.Roll(100)) };
            }

            if (draft.Race is not null && previousRace is not null && previousRace != draft.Race)
            {
                draft = MarkStale(draft, ["characteristics", "woundsFate", "randomTalents", "career"],
                    $"Race changed from {previousRace} to {draft.Race} on Table 2-1/2-2/2-3/2-5.");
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

            // ---- 3. Characteristics ----------------------------------------------------------
            if (raceEnum is not null && steps.Contains("characteristics"))
            {
                var profile = NpcGenerationContent.ProfileFor(raceEnum.Value);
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
                    A = CharacteristicGeneration.Attacks,
                    Mag = CharacteristicGeneration.Magic,
                    IP = CharacteristicGeneration.InsanityPoints,
                    M = profile.Movement,
                };
                var rolls = rolled.ToDictionary(kv => kv.Key.ToString(), kv => kv.Value.Roll);
                draft = ClearStale(draft with { Characteristics = characteristics, CharacteristicRolls = rolls }, "characteristics");
            }

            // ---- 4. Wounds & Fate -------------------------------------------------------------
            if (raceEnum is not null && steps.Contains("woundsFate"))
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

            // ---- 5. Random talents --------------------------------------------------------
            if (raceEnum is not null && steps.Contains("randomTalents"))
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

            // ---- 7. Starting career ---------------------------------------------------------
            var careerChanged = false;
            if (request.CareerSlug is not null)
            {
                var career = await db.Careers.FirstOrDefaultAsync(c => c.Slug == request.CareerSlug, ct);
                if (career is null)
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "career_not_found", $"No career with slug '{request.CareerSlug}'.", "careerSlug"));
                }

                careerChanged = career.Slug != draft.CareerSlug;
                draft = ClearStale(draft with { CareerSlug = career.Slug, CareerName = career.Name }, "career");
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
                    draft with { CareerSlug = career.Slug, CareerName = career.Name, RolledCareerSlug = career.Slug },
                    "career");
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
                var resolution = await ResolveCareerChoicesAsync(
                    db, draft.CareerSlug, request.CareerChoiceSelections, draft.Characteristics,
                    steps.Contains("careerChoices") ? dice : null, ct);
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
            if (draft.CareerSlug is not null && draft.FreeAdvanceKey is null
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
                    var state = new AdvancementState(
                        new Dictionary<AdvanceKey, int>(),
                        new CareerSummary(draft.CareerSlug, tier, new HashSet<string>(), scheme!,
                            new HashSet<string>(), new HashSet<string>()),
                        new XpState(0, 0));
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

            if (draft.CareerSlug is not null && advanceCount > 0)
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

            draft = draft with { PendingShallyaMercyOffer = draft.ShallyaMercyUsed ? null : FindBestShallyaMercyOffer(draft) };

            return TypedResults.Ok(draft);
        });
    }

    // ---- Choice groups ---------------------------------------------------------------------

    private sealed record ChoiceResolution(
        List<NpcChoiceGroupDto>? Groups, int UnresolvedCount, ErrorEnvelope? Error);

    private static async Task<ChoiceResolution> ResolveCareerChoicesAsync(
        RulesDbContext db, string careerSlug, IReadOnlyDictionary<string, string>? selections,
        NpcCharacteristicsDto characteristics, WFRP.Rules.Dice.IDieSource? randomiseWith, CancellationToken ct)
    {
        var career = await db.Careers
            .Include(c => c.SkillOptions).ThenInclude(o => o.Skill)
            .Include(c => c.TalentOptions).ThenInclude(o => o.Talent)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Trapping)
            .FirstOrDefaultAsync(c => c.Slug == careerSlug, ct);

        if (career is null)
        {
            return new ChoiceResolution(null, 0, new ErrorEnvelope("career_not_found", $"No career with slug '{careerSlug}'.", "careerSlug"));
        }

        var specs = new List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>();

        specs.AddRange(career.SkillOptions.GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "skill", GroupIndex: g.Key,
            Options: g.Select(o => new NpcChoiceGroupOptionDto(
                o.Skill.Slug, o.Specialisation is null ? o.Skill.Name : $"{o.Skill.Name} ({o.Specialisation})",
                o.Skill.Characteristic)).ToList())));

        specs.AddRange(career.TalentOptions.Where(o => o.Talent is not null).GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "talent", GroupIndex: g.Key,
            Options: g.Select(o => new NpcChoiceGroupOptionDto(o.Talent!.Slug, o.Talent.Name)).ToList())));

        specs.AddRange(career.TrappingOptions.Where(o => o.Trapping is not null).GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "trapping", GroupIndex: g.Key,
            Options: g.Select(o => new NpcChoiceGroupOptionDto(o.Trapping!.Slug, o.Trapping.Name)).ToList())));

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
            if (spec.Options is null || !spec.Options.Any(o => o.Slug == slug))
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

            var ruleGroup = new ChoiceGroup(spec.GroupIndex, [.. spec.Options.Select(o => o.Slug)]);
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
                var chosenOption = spec.Options.FirstOrDefault(o => o.Slug == chosen);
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

    // ---- Career scheme / Free Advance ------------------------------------------------------

    private static async Task<CareerScheme?> BuildCareerSchemeAsync(RulesDbContext db, string careerSlug, CancellationToken ct)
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

    private static async Task<IReadOnlyList<WFRP.Rules.Generation.RandomTableEntry>> ProjectTableAsync(
        RulesDbContext db, string tableCode, string columnKey, CancellationToken ct) =>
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

    private static bool TryParseRace(string slug, out Race race)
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
        StaleReasons: new Dictionary<string, string>());
}
