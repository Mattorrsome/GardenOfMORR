using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Characters;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Npcs;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Generation;
using WFRP.Rules.Advancement;
using WFRP.Rules.Derived;
using WFRP.Rules.Generation;

namespace WFRP.Api.Endpoints.Characters;

// ---- Wire DTOs --------------------------------------------------------------------------------
// Same stateless-draft idiom as `NpcGenerationEndpoints.cs`'s `NpcDraftDto` (story 17), reusing its
// public sub-DTOs (`NpcCharacteristicsDto`/`NpcSkillDto`/`NpcTalentDto`/`NpcChoiceGroupDto`/
// `NpcShallyaMercyOfferDto`) rather than re-declaring byte-identical shapes -- but never the NPC
// draft type itself; of its helpers only the shared `RuleTextsAsync` enrichment is reused.
// `CharacterDraftDto` deliberately has NO `Vampire`/`AdvanceCount`/`Advances`-via-spend fields: a PC
// only ever creates "from scratch" and only ever earns advances via the one Free Advance.

public sealed record CharacterDraftDto(
    string? Sex,
    string? Race,
    NpcCharacteristicsDto Characteristics,
    IReadOnlyDictionary<string, int> CharacteristicRolls,
    IReadOnlyList<string> RandomTalents,
    IReadOnlyList<NpcSkillDto> RacialSkills,
    IReadOnlyList<NpcTalentDto> RacialTalents,
    string? CareerSlug,
    string? CareerName,
    string? RolledCareerSlug,
    IReadOnlyList<NpcChoiceGroupDto> CareerChoiceGroups,
    int UnresolvedGroupCount,
    string? FreeAdvanceKey,
    bool ShallyaMercyUsed,
    NpcShallyaMercyOfferDto? PendingShallyaMercyOffer,
    /// <summary>The one Free Advance, keyed by <see cref="AdvanceKey"/> -- the only source of a
    /// PC draft's advances (never an NPC-style advance-count spend).</summary>
    IReadOnlyDictionary<string, int> Advances,
    IReadOnlyList<string> StaleSteps,
    IReadOnlyDictionary<string, string> StaleReasons)
{
    /// <summary>Result lines per talent slug (random, racial and chosen talents alike), from
    /// <c>TestTotals</c>; a talent with none is absent. Recomputed on every response.</summary>
    public IReadOnlyDictionary<string, IReadOnlyList<TestLineDto>> TalentLines { get; init; } =
        new Dictionary<string, IReadOnlyList<TestLineDto>>();

    /// <summary>Enrichment (AD-13): name and rule text keyed <c>"skill:{slug}"</c>/<c>"talent:{slug}"</c>
    /// for every skill/talent the draft names, every career choice option included. Rebuilt every call.</summary>
    public IReadOnlyDictionary<string, NpcRuleTextDto> RuleTexts { get; init; } =
        new Dictionary<string, NpcRuleTextDto>();

    /// <summary>Enrichment (2026-11-17): the roll plus Starting Profile talents plus the Free Advance --
    /// what the preview and the test totals show; <c>Characteristics</c> stays the raw roll.</summary>
    public NpcCharacteristicsDto? Current { get; init; }

    /// <summary>Enrichment (2026-11-23): the Advancement profile table's rows; null until a race is rolled.</summary>
    public IReadOnlyList<ProfileRowDto>? Profile { get; init; }

    /// <summary>Enrichment (2026-11-18): the chosen career trappings, for the preview. Rebuilt every call.</summary>
    public DraftEquipmentDto? CareerEquipment { get; init; }

    /// <summary>Starting money in gold crowns (2d10, rolled by <c>StartingKit.RollStartingMoney</c>); round-trips.</summary>
    public int? StartingGc { get; init; }

    /// <summary>Enrichment (2026-12-17): the universal PC starting kit, names resolved through the
    /// book-filtered catalogue (slug fallback when filtered out). Rebuilt every call.</summary>
    public IReadOnlyList<StartingKitItemDto> StartingKit { get; init; } = [];
}

public sealed record StartingKitItemDto(string Kind, string? Slug, string Name, int Quantity);

public sealed record CharacterStepOptionsDto(
    IReadOnlyList<string> Sexes, IReadOnlyList<string> Races, IReadOnlyList<NpcOption> StartingCareers,
    int? RandomTalentCount);

public sealed record CharacterGenerateRequest(
    CharacterDraftDto? Draft,
    /// <summary>Step keys to (re)roll: "sex", "race", "characteristics", "woundsFate",
    /// "randomTalents", "career", "careerChoices", "freeAdvance", "money" -- the eight WFRPCore steps
    /// `NpcGenerateRequest.Steps` names (minus the two vampire-only steps) plus starting money.</summary>
    IReadOnlyList<string>? Steps,
    bool RandomiseAll,
    string? Sex,
    string? Race,
    string? CareerSlug,
    IReadOnlyDictionary<string, string>? CareerChoiceSelections,
    string? AcceptShallyaMercyCharacteristic);

/// <summary>
/// <c>POST /api/characters/generate</c> (CAP-8): the PC-only "from scratch" path over the same
/// <c>WFRP.Rules.Generation</c>/<c>WFRP.Rules.Advancement</c> primitives story 17's NPC Maker
/// already wraps (<see cref="NpcGenerationEndpoints"/>) -- reused directly where they are public
/// (<see cref="NpcGenerationContent"/>, every <c>WFRP.Rules</c> function) and re-implemented only
/// where the reusable logic is private to that frozen file (table projection, choice-group
/// resolution). Deliberately parallel, never generalized (this story's own Design Notes): no
/// vampire branch, no <c>NpcAdvanceSpending</c>, no Common-NPC-template/bestiary/creature-career
/// entry path -- a PC has exactly one entry path and never receives an unearned advance count.
/// </summary>
public static class CharacterGenerationEndpoints
{
    private static readonly string[] AllSteps =
        ["sex", "race", "characteristics", "woundsFate", "randomTalents", "career", "careerChoices", "freeAdvance", "money"];

    public static void MapCharacterGenerationEndpoints(this IEndpointRouteBuilder app)
    {
        var characters = app.MapGroup("/api/characters").RequireAuthorization();

        characters.MapGet("/options", async Task<Results<Ok<CharacterStepOptionsDto>, BadRequest<ErrorEnvelope>>>
            (string? race, RulesDbContext db, CancellationToken ct) =>
        {
            var (options, error) = await NpcStepOptions.LoadAsync(db, race, null, null, null, ct);
            return error is not null
                ? TypedResults.BadRequest(error)
                : TypedResults.Ok(new CharacterStepOptionsDto(options!.Sexes, options.Races, options.StartingCareers, race is null ? null : options.RandomTalentCount));
        });

        characters.MapPost("/generate", async Task<Results<Ok<CharacterDraftDto>, BadRequest<ErrorEnvelope>>>
            (CharacterGenerateRequest request, RulesDbContext db, CancellationToken ct) =>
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
                draft = MarkStale(draft, ["characteristics", "woundsFate", "career"],
                    "Choice Invalid due to Changes Re-roll or Reselect");
                draft = draft with { RolledCareerSlug = null, RandomTalents = [] };
            }

            Race? raceEnum = draft.Race is not null && TryParseRace(draft.Race, out var parsedRace) ? parsedRace : null;
            if (draft.Race is not null && raceEnum is null)
            {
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

                if (draft.Race is null)
                {
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "career_needs_race", "Choose a race before a starting career.", "careerSlug"));
                }

                var (careerOptions, _) = await NpcStepOptions.LoadAsync(db, draft.Race, null, null, null, ct);
                if (!careerOptions!.StartingCareers.Any(c => c.Slug == career.Slug))
                {
                    var raceLabel = string.Join(" ", draft.Race.Split('-').Select(w => char.ToUpperInvariant(w[0]) + w[1..]));
                    return TypedResults.BadRequest(new ErrorEnvelope(
                        "career_not_starting",
                        $"{career.Name} is not a starting career for {raceLabel} (Table 2-5: Starting Career).",
                        "careerSlug"));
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
                // Earlier picks stay picked: a new pick re-resolves every group, so carry the chosen
                // ones forward (same as the NPC endpoint). The dice re-roll all of them.
                var selections = steps.Contains("careerChoices")
                    ? new Dictionary<string, string>()
                    : draft.CareerChoiceGroups
                        .Where(g => g.ChosenSlug is not null && g.Options.Count > 1)
                        .ToDictionary(g => $"{g.Kind}:{g.GroupIndex}", g => g.ChosenSlug!);
                foreach (var (key, slug) in request.CareerChoiceSelections ?? new Dictionary<string, string>())
                {
                    selections[key] = slug;
                }

                var resolution = await ResolveCareerChoicesAsync(
                    db, draft.CareerSlug, selections, draft.Characteristics,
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
                    var state = AdvancementState.AtCreation(draft.CareerSlug, tier, scheme!);
                    var outcome = AdvancementEngine.Advance(state, new AdvancePurchase.FreeAdvance(key.Value, AlreadyUsed: false));
                    if (outcome.IsSuccess)
                    {
                        draft = draft with
                        {
                            FreeAdvanceKey = key.Value.ToString(),
                            Advances = new Dictionary<string, int> { [key.Value.ToString()] = AdvanceKeys.StepFor(key.Value) },
                        };
                    }
                    else if (explicitFreeAdvanceRoll)
                    {
                        return TypedResults.BadRequest(new ErrorEnvelope(
                            outcome.Refusal!.Code, outcome.Refusal.Message, outcome.Refusal.Field));
                    }
                }
            }

            // ---- Shallya's Mercy -- offered, never applied automatically -----------------------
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

            draft = draft with
            {
                PendingShallyaMercyOffer = draft.ShallyaMercyUsed ? null : FindBestShallyaMercyOffer(draft)
            };

            var heldTalents = DraftProfile.HeldTalents(draft.RacialTalents, draft.RandomTalents, draft.CareerChoiceGroups).ToList();
            var current = await DraftProfile.CurrentAsync(db, draft.Characteristics, draft.Advances, heldTalents, ct);
            var totals = await DraftTestTotals.ComputeAsync(
                db, current, draft.RandomTalents, draft.RacialSkills, draft.RacialTalents, draft.CareerChoiceGroups, [], [], [], ct);
            draft = draft with
            {
                RacialSkills = totals.RacialSkills, CareerChoiceGroups = totals.CareerChoiceGroups, TalentLines = totals.TalentLines,
                Current = current,
                Profile = await DraftProfile.RowsAsync(db, draft.Race, draft.Characteristics, draft.Advances, heldTalents, draft.CareerSlug, ct),
                CareerEquipment = await DraftEquipment.BuildAsync(db, totals.CareerChoiceGroups, current.SB, ct),
            };
            draft = draft with
            {
                RuleTexts = await NpcGenerationEndpoints.RuleTextsAsync(
                    db,
                    draft.RacialSkills.Select(s => s.SkillSlug),
                    draft.RacialTalents.Select(t => t.TalentSlug).Concat(draft.RandomTalents),
                    draft.CareerChoiceGroups,
                    ct),
            };

            // ---- Starting money + kit (2026-12-17) ---------------------------------------------
            if (steps.Contains("money") || draft.StartingGc is null)
            {
                draft = draft with { StartingGc = WFRP.Rules.Generation.StartingKit.RollStartingMoney(dice) };
            }

            var kitWeaponSlugs = WFRP.Rules.Generation.StartingKit.Items
                .Where(i => i.Kind == StartingKitItemKind.Weapon).Select(i => i.Slug!).ToList();
            var kitTrappingSlugs = WFRP.Rules.Generation.StartingKit.Items
                .Where(i => i.Kind == StartingKitItemKind.Trapping).Select(i => i.Slug!).ToList();
            var weaponNames = await db.Weapons.Where(w => kitWeaponSlugs.Contains(w.Slug))
                .ToDictionaryAsync(w => w.Slug, w => w.Name, ct);
            var trappingNames = await db.Trappings.Where(t => kitTrappingSlugs.Contains(t.Slug))
                .ToDictionaryAsync(t => t.Slug, t => t.Name, ct);
            draft = draft with
            {
                StartingKit = WFRP.Rules.Generation.StartingKit.Items.Select(i => i.Kind switch
                {
                    StartingKitItemKind.Weapon => new StartingKitItemDto("weapon", i.Slug, KitName(weaponNames, i.Slug!), i.Quantity),
                    StartingKitItemKind.Trapping => new StartingKitItemDto("trapping", i.Slug, KitName(trappingNames, i.Slug!), i.Quantity),
                    _ => new StartingKitItemDto("text", null, i.Text!, i.Quantity),
                }).ToList(),
            };

            return TypedResults.Ok(draft);
        }).RequireRateLimiting("generation");
    }

    // ---- Choice groups (re-implemented: `NpcGenerationEndpoints.ResolveCareerChoicesAsync` is
    // private to that frozen file) ------------------------------------------------------------

    private sealed record ChoiceResolution(
        List<NpcChoiceGroupDto>? Groups, int UnresolvedCount, ErrorEnvelope? Error);

    private static async Task<ChoiceResolution> ResolveCareerChoicesAsync(
        RulesDbContext db, string careerSlug, IReadOnlyDictionary<string, string>? selections,
        NpcCharacteristicsDto characteristics, WFRP.Rules.Dice.IDieSource? randomiseWith, CancellationToken ct)
    {
        var career = await db.Careers
            .Include(c => c.SkillOptions).ThenInclude(o => o.Skill)
            .Include(c => c.TalentOptions).ThenInclude(o => o.Talent)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Trapping)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Weapon)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Armour)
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
                o.Skill.Characteristic, o.Specialisation)).ToList())));

        specs.AddRange(career.TalentOptions.Where(o => o.Talent is not null).GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "talent", GroupIndex: g.Key,
            Options: g.Select(o => new NpcChoiceGroupOptionDto(o.Talent!.Slug, o.Talent.Name)).ToList())));

        // Every trapping option is offered (2026-11-17), linked or not: its text is its identity.
        specs.AddRange(career.TrappingOptions.GroupBy(o => o.GroupIndex).Select(g => (
            Kind: "trapping", GroupIndex: g.Key,
            Options: g.Select(o => CreatureCareerProjection.TrappingOption(o.Text, o.Items, o.Remainder, o.Quantity)).ToList())));

        selections ??= new Dictionary<string, string>();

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

    // ---- Career scheme / Free Advance (re-implemented, same reason) ------------------------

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

    private static NpcShallyaMercyOfferDto? FindBestShallyaMercyOffer(CharacterDraftDto draft)
    {
        int? bestRoll = null;
        NpcShallyaMercyOfferDto? best = null;

        foreach (var (key, roll) in draft.CharacteristicRolls)
        {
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

    private static async Task<IReadOnlyList<RandomTableEntry>> ProjectTableAsync(
        RulesDbContext db, string tableCode, string? columnKey, CancellationToken ct) =>
        await db.RandomTableEntries
            .Where(e => e.Table.Code == tableCode && e.ColumnKey == columnKey)
            .OrderBy(e => e.RollMin)
            .Select(e => new RandomTableEntry(e.RollMin, e.RollMax, e.Result))
            .ToListAsync(ct);

    private static ErrorEnvelope? RequireSeeded(
        IReadOnlyList<RandomTableEntry> entries, string tableCode, string race, string field) =>
        entries.Count == 0
            ? new ErrorEnvelope("table_not_seeded", $"No {tableCode} entries are seeded for race '{race}'.", field)
            : null;

    /// <summary>Catalogue name, or the title-cased slug when the book filter hides the entry.</summary>
    private static string KitName(Dictionary<string, string> names, string slug) =>
        names.TryGetValue(slug, out var name)
            ? name
            : string.Join(" ", slug.Split('-').Select(w => char.ToUpperInvariant(w[0]) + w[1..]));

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

    private static CharacterDraftDto MarkStale(CharacterDraftDto draft, IEnumerable<string> keys, string reason)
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

    private static CharacterDraftDto ClearStale(CharacterDraftDto draft, string key)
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

    private static CharacterDraftDto EmptyDraft() => new(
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
        Advances: new Dictionary<string, int>(),
        StaleSteps: [],
        StaleReasons: new Dictionary<string, string>());
}
