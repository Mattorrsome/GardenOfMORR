using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Authorization;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Npcs;
using WFRP.Rules;
using WFRP.Rules.Advancement;

namespace WFRP.Api.Endpoints.Characters;

/// <summary>
/// The Advancement tab's server actions (2026-11-17 advancement design, approach 1: one action per
/// button). Each loads the saved character into <see cref="AdvancementStateLoader"/>'s plain state, asks
/// <see cref="AdvancementEngine"/>, writes the outcome and its log entry into the document, saves through
/// the same validate-then-save pipeline as every character write, and answers with the character plus
/// what is open next -- one round trip per click; the client never works out legality (AD-13).
/// </summary>
public static class CharacterAdvancementEndpoints
{
    private const string CreationChoicesOpenMessage = "Pick your open Creation choices first.";

    public static void MapCharacterAdvancementEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/characters").RequireAuthorization();

        group.MapGet("/{id:guid}/advancement",
            async Task<Results<Ok<AdvancementDto>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, failure) = await ReadOwnedAsync(id, ctx, appDb, ct);
            if (failure is not null)
            {
                return Fail<AdvancementDto>(failure);
            }

            var loaded = await AdvancementStateLoader.LoadAsync(rulesDb, owned!.Document, ct);
            return loaded.IsSuccess ? TypedResults.Ok(Project(loaded.Value, owned.Document)) : TypedResults.BadRequest(ToError(loaded.Refusal!));
        });

        group.MapPost("/{id:guid}/advance",
            async Task<Results<Ok<AdvancementActionResponse>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, AdvancePurchaseRequest request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, failure) = await ReadOwnedAsync(id, ctx, appDb, ct);
            if (failure is not null)
            {
                return Fail<AdvancementActionResponse>(failure);
            }

            var document = owned!.Document;
            var loaded = await AdvancementStateLoader.LoadAsync(rulesDb, document, ct);
            if (!loaded.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(loaded.Refusal!));
            }

            if (request.Kind != "freeAdvance" && CreationChoicesOpen(loaded.Value))
            {
                return TypedResults.BadRequest(new ErrorEnvelope("creation-choices-open", CreationChoicesOpenMessage, "kind"));
            }

            var (purchase, target, requestError) = await BuildPurchaseAsync(rulesDb, loaded.Value, request, ct);
            if (requestError is not null)
            {
                return TypedResults.BadRequest(requestError);
            }

            var outcome = AdvancementEngine.Advance(loaded.Value.State, purchase!);
            if (!outcome.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(outcome.Refusal!));
            }

            if (purchase is AdvancePurchase.CareerEntry)
            {
                var (choices, pickError) = ResolveEntry(target!, request.Picks);
                if (pickError is not null)
                {
                    return TypedResults.BadRequest(pickError);
                }

                EnterCareer(document, loaded.Value, target!, choices!);
            }
            else
            {
                Apply(document, loaded.Value.CurrentEntry, purchase!, outcome.Value);
            }

            AddSpent(document, outcome.Value.XpCost);
            return await SaveAndRespondAsync(owned, rulesDb, appDb, outcome.Value.XpCost, outcome.Value.RequiresGmApproval, outcome.Value.IsSpecialTraining, ct);
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        // Creation choices open never block undo or reset: they are the way back (advancement decided 17).
        group.MapPost("/{id:guid}/purchases/{index:int}/undo",
            async Task<Results<Ok<AdvancementActionResponse>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, int index, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, loaded, failure) = await ReadAndLoadAsync(id, ctx, appDb, rulesDb, ct);
            if (failure is not null)
            {
                return failure;
            }

            var undo = AdvancementEngine.Undo(loaded!.State, index);
            if (!undo.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(undo.Refusal!));
            }

            UndoPurchase(owned!.Document, loaded.CurrentEntry, index, undo.Value);
            await ClampWoundsAsync(rulesDb, owned.Document, ct);
            return await SaveAndRespondAsync(owned, rulesDb, appDb, -undo.Value.Xp, false, false, ct);
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapPost("/{id:guid}/career/reset",
            async Task<Results<Ok<AdvancementActionResponse>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, loaded, failure) = await ReadAndLoadAsync(id, ctx, appDb, rulesDb, ct);
            if (failure is not null)
            {
                return failure;
            }

            var purchases = loaded!.State.CurrentPurchases;
            for (var i = purchases.Count - 1; i >= 0; i--)
            {
                UndoPurchase(owned!.Document, loaded.CurrentEntry, i, purchases[i]);
            }

            await ClampWoundsAsync(rulesDb, owned!.Document, ct);
            return await SaveAndRespondAsync(owned, rulesDb, appDb, -purchases.Sum(p => p.Xp), false, false, ct);
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapPost("/{id:guid}/career/finish",
            async Task<Results<Ok<AdvancementActionResponse>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, FinishRequest? request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, loaded, failure) = await ReadAndLoadAsync(id, ctx, appDb, rulesDb, ct);
            if (failure is not null)
            {
                return failure;
            }

            if (CreationChoicesOpen(loaded!))
            {
                return TypedResults.BadRequest(new ErrorEnvelope("creation-choices-open", CreationChoicesOpenMessage, "kind"));
            }

            var picks = (request?.Picks ?? new Dictionary<string, IReadOnlyList<PickDto>>())
                .ToDictionary(p => p.Key, p => (IReadOnlyList<Pick>)[.. p.Value.Select(d => new Pick(d.Slug, NullIfBlank(d.Spec)))]);
            var finish = AdvancementEngine.Finish(loaded.State, picks);
            if (!finish.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(finish.Refusal!));
            }

            foreach (var (purchase, outcome) in finish.Value)
            {
                Apply(owned!.Document, loaded.CurrentEntry, purchase, outcome);
            }

            var cost = finish.Value.Sum(b => b.Outcome.XpCost);
            AddSpent(owned!.Document, cost);
            return await SaveAndRespondAsync(owned, rulesDb, appDb, cost, finish.Value.Any(b => b.Outcome.RequiresGmApproval), false, ct);
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();

        group.MapGet("/{id:guid}/career-options",
            async Task<Results<Ok<IReadOnlyList<CareerOptionDto>>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, failure) = await ReadOwnedAsync(id, ctx, appDb, ct);
            if (failure is not null)
            {
                return Fail<IReadOnlyList<CareerOptionDto>>(failure);
            }

            var loaded = await AdvancementStateLoader.LoadAsync(rulesDb, owned!.Document, ct);
            if (!loaded.IsSuccess)
            {
                return TypedResults.BadRequest(ToError(loaded.Refusal!));
            }

            var state = loaded.Value.State;
            var current = state.CurrentCareer;
            var candidates = await AdvancementStateLoader.EntryCandidatesAsync(rulesDb, state.Character.IsNpc, ct);
            IReadOnlyList<CareerOptionDto> options = [.. candidates
                .Select(c => (Career: c, Group: c.Summary.IsCreature ? "creature"
                    : current.ExitSlugs.Contains(c.Summary.Slug) ? "exit"
                    : c.Summary.Tier == CareerTier.Basic ? "basic" : null))
                .Where(x => x.Group is not null && x.Career.Summary.Slug != current.Slug
                    && (!x.Career.Summary.VampireOnly || state.Character.IsVampire))
                .OrderBy(x => x.Group switch { "exit" => 0, "basic" => 1, _ => 2 })
                .ThenBy(x => x.Career.Summary.Name, StringComparer.Ordinal)
                .Select(x =>
                {
                    var outcome = AdvancementEngine.Advance(state, new AdvancePurchase.CareerEntry(x.Career.Summary));
                    return new CareerOptionDto(x.Career.Summary.Slug, x.Career.Summary.Name, x.Group!,
                        outcome.IsSuccess ? outcome.Value.XpCost : null, outcome.IsSuccess && outcome.Value.RequiresGmApproval,
                        outcome.IsSuccess ? null : outcome.Refusal!.Message, TrappingsGained(owned.Document, x.Career));
                })];
            return TypedResults.Ok(options);
        });

        group.MapGet("/{id:guid}/career-options/{slug}/groups",
            async Task<Results<Ok<IReadOnlyList<EntryGroupDto>>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, string slug, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, failure) = await ReadOwnedAsync(id, ctx, appDb, ct);
            if (failure is not null)
            {
                return Fail<IReadOnlyList<EntryGroupDto>>(failure);
            }

            // The character's own starting career resolves whatever books are off (AD-10), as `/career/trappings` does.
            var starting = owned!.Document["careerHistory"] is JsonArray { Count: > 0 } h ? h[0]?["careerSlug"]?.GetValue<string>() : null;
            var target = await AdvancementStateLoader.CareerAsync(rulesDb, slug, saved: slug == starting, ct);
            return target is null ? TypedResults.NotFound() : TypedResults.Ok(EntryGroups(target));
        });

        // The starting career's trappings, added late: never blocked by the lock or open creation choices (decided 7).
        group.MapPost("/{id:guid}/career/trappings",
            async Task<Results<Ok<AdvancementActionResponse>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
            (Guid id, FinishRequest? request, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct) =>
        {
            var (owned, loaded, failure) = await ReadAndLoadAsync(id, ctx, appDb, rulesDb, ct);
            if (failure is not null)
            {
                return failure;
            }

            var (trappings, error) = ResolveTrappings(loaded!.Starting, request?.Picks);
            if (error is not null)
            {
                return TypedResults.BadRequest(error);
            }

            CareerTrappings.Add(owned!.Document, trappings!);
            return await SaveAndRespondAsync(owned, rulesDb, appDb, 0, false, false, ct);
        }).AddEndpointFilter<AntiforgeryEndpointFilter>();
    }

    /// <summary>The groups entering <paramref name="target"/> needs a pick for: trapping groups with alternatives,
    /// and for a creature career (a fixed package, decided 16) its skill and talent groups that are not one fixed option.</summary>
    private static IReadOnlyList<EntryGroupDto> EntryGroups(LoadedCareer target)
    {
        var groups = target.TrappingGroups.Where(g => g.Options.Count > 1)
            .Select(g => new EntryGroupDto($"trapping:{g.GroupIndex}", 1, [.. g.Options.Select(o => new EntryOptionDto(o.Slug, null, o.Label, false))]))
            .ToList();
        if (!target.Summary.IsCreature)
        {
            return groups;
        }

        groups.AddRange(target.Summary.SkillGroups.Where(g => g.Options is not [{ WildcardCount: 0 }])
            .Select(g => new EntryGroupDto($"skill:{g.GroupIndex}", Progress.Needed(g), [.. g.Options.Select(o => new EntryOptionDto(
                o.Slug, o.Spec, target.Labels.GetValueOrDefault(AdvancementStateLoader.SkillKey(o), o.Slug), o.WildcardCount > 0))])));
        groups.AddRange(target.Summary.TalentGroups.Where(g => g.Options.Count > 1)
            .Select(g => new EntryGroupDto($"talent:{g.GroupIndex}", 1, [.. g.Options.Select(o => new EntryOptionDto(
                o, null, target.Labels.GetValueOrDefault(AdvancementStateLoader.TalentKey(o), o), false))])));
        return groups;
    }

    /// <summary>Single-option trapping groups not already held, then each group with alternatives as "a or b".</summary>
    private static IReadOnlyList<string> TrappingsGained(JsonObject document, LoadedCareer career) =>
        [.. career.TrappingGroups
            .Select(g => g.Options.Count > 1 ? string.Join(" or ", g.Options.Select(o => o.Label))
                : CareerTrappings.Holds(document, g.Options[0]) ? null : g.Options[0].Label)
            .OfType<string>()];

    // ---- reading, saving, answering ---------------------------------------------------------------

    internal sealed record Owned(CharacterDocument Row, JsonObject Document);

    internal sealed record Failure(int Status, ErrorEnvelope? Error);

    internal static async Task<(Owned? Owned, Failure? Failure)> ReadOwnedAsync(Guid id, HttpContext ctx, AppDbContext appDb, CancellationToken ct)
    {
        if (!CharacterEndpoints.TryGetUserId(ctx, out var userId))
        {
            return (null, new Failure(401, null));
        }

        var row = await appDb.Characters.FirstOrDefaultAsync(c => c.Id == id && c.OwnerId == userId, ct);
        if (row is null)
        {
            return (null, new Failure(404, null));
        }

        return CharacterEndpoints.TryReadDocument(row, out var document, out var error)
            ? (new Owned(row, document), null)
            : (null, new Failure(error!.Code == DocumentGuards.NewerVersionCode ? 409 : 400, error));
    }

    private static async Task<(Owned? Owned, LoadedAdvancement? Loaded,
        Results<Ok<AdvancementActionResponse>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>? Failure)>
        ReadAndLoadAsync(Guid id, HttpContext ctx, AppDbContext appDb, RulesDbContext rulesDb, CancellationToken ct)
    {
        var (owned, failure) = await ReadOwnedAsync(id, ctx, appDb, ct);
        if (failure is not null)
        {
            return (null, null, Fail<AdvancementActionResponse>(failure));
        }

        var loaded = await AdvancementStateLoader.LoadAsync(rulesDb, owned!.Document, ct);
        return loaded.IsSuccess ? (owned, loaded.Value, null) : (null, null, TypedResults.BadRequest(ToError(loaded.Refusal!)));
    }

    internal static Results<Ok<T>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult> Fail<T>(Failure failure) =>
        failure.Status switch
        {
            401 => TypedResults.Unauthorized(),
            404 => TypedResults.NotFound(),
            409 => TypedResults.Conflict(failure.Error!),
            _ => TypedResults.BadRequest(failure.Error!),
        };

    /// <summary>Validates and saves the edited document (the `xmin` token alone turns a race into one 409),
    /// then answers with it and a fresh projection.</summary>
    internal static async Task<Results<Ok<AdvancementActionResponse>, BadRequest<ErrorEnvelope>, Conflict<ErrorEnvelope>, NotFound, UnauthorizedHttpResult>>
        SaveAndRespondAsync(Owned owned, RulesDbContext rulesDb, AppDbContext appDb, int xpCost, bool gmApproval, bool specialTraining, CancellationToken ct)
    {
        var updated = owned.Document.Deserialize<JsonElement>();
        var error = await CharacterEndpoints.ValidateAsync(updated, rulesDb, ct);
        if (error is not null)
        {
            return TypedResults.BadRequest(error);
        }

        owned.Row.SchemaVersion = CharacterSchemaValidator.CurrentVersion;
        owned.Row.Document = updated.GetRawText();
        owned.Row.UpdatedUtc = DateTime.UtcNow;

        switch (await DocumentGuards.SaveAsync(appDb, owned.Row, null, ct))
        {
            case SaveOutcome.Gone:
                return TypedResults.NotFound();
            case SaveOutcome.Conflict:
                return TypedResults.Conflict(DocumentGuards.EditConflict);
        }

        var saved = JsonNode.Parse(owned.Row.Document)!.AsObject();
        var reloaded = await AdvancementStateLoader.LoadAsync(rulesDb, saved, ct);
        if (!reloaded.IsSuccess)
        {
            return TypedResults.BadRequest(ToError(reloaded.Refusal!));
        }

        return TypedResults.Ok(new AdvancementActionResponse(
            CharacterEndpoints.ToDto(owned.Row, saved), Project(reloaded.Value, saved), xpCost, gmApproval, specialTraining));
    }

    internal static bool CreationChoicesOpen(LoadedAdvancement loaded) =>
        Progress.CreationChoicesOpen(loaded.Starting.Summary,loaded.State.Character, loaded.FreeAdvanceTaken, loaded.CareerCount);

    internal static ErrorEnvelope ToError(RuleRefusal refusal) => new(refusal.Code, refusal.Message, refusal.Field);

    // ---- the request → purchase mapping -----------------------------------------------------------

    private static async Task<(AdvancePurchase? Purchase, LoadedCareer? Target, ErrorEnvelope? Error)> BuildPurchaseAsync(
        RulesDbContext rulesDb, LoadedAdvancement loaded, AdvancePurchaseRequest request, CancellationToken ct)
    {
        SkillRef? Skill() => string.IsNullOrEmpty(request.SkillSlug) ? null : new SkillRef(request.SkillSlug, NullIfBlank(request.Spec));

        switch (request.Kind)
        {
            case "characteristic":
                return Enum.TryParse<AdvanceKey>(request.Key, out var key)
                    ? (new AdvancePurchase.CharacteristicAdvance(key), null, null)
                    : (null, null, InvalidKey(request.Key));
            case "freeAdvance":
                return Enum.TryParse<AdvanceKey>(request.Key, out var freeKey)
                    ? (new AdvancePurchase.FreeAdvance(freeKey, loaded.FreeAdvanceTaken), null, null)
                    : (null, null, InvalidKey(request.Key));
            case "skill":
                return Skill() is { } skill ? (new AdvancePurchase.SkillPurchase(skill), null, null) : (null, null, MissingField("skillSlug"));
            case "skillMastery":
                return Skill() is { } mastered ? (new AdvancePurchase.SkillMastery(mastered), null, null) : (null, null, MissingField("skillSlug"));
            case "talent":
                return string.IsNullOrEmpty(request.TalentSlug)
                    ? (null, null, MissingField("talentSlug"))
                    : (new AdvancePurchase.TalentPurchase(request.TalentSlug), null, null);
            case "careerEntry":
            {
                if (string.IsNullOrEmpty(request.TargetCareerSlug))
                {
                    return (null, null, MissingField("targetCareerSlug"));
                }

                var target = await AdvancementStateLoader.CareerAsync(rulesDb, request.TargetCareerSlug, saved: false, ct);
                return target is null
                    ? (null, null, new ErrorEnvelope("unresolved_reference", $"'{request.TargetCareerSlug}' does not resolve to a career row.", "targetCareerSlug"))
                    : (new AdvancePurchase.CareerEntry(target.Summary), target, null);
            }
            case "specialTraining" when request.SpecialTrainingKind == "skill" && !string.IsNullOrEmpty(request.SkillSlug):
                return (new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Skill, request.SkillSlug, NullIfBlank(request.Spec)), null, null);
            case "specialTraining" when request.SpecialTrainingKind == "talent" && !string.IsNullOrEmpty(request.TalentSlug):
                return (new AdvancePurchase.SpecialTraining(SpecialTrainingKind.Talent, request.TalentSlug), null, null);
            case "specialTraining":
                return (null, null, new ErrorEnvelope("invalid_special_training",
                    "specialTrainingKind must be 'skill' or 'talent', with the matching slug field set.", "specialTrainingKind"));
            default:
                return (null, null, new ErrorEnvelope("invalid_purchase_kind", $"'{request.Kind}' is not a recognised advance purchase kind.", "kind"));
        }
    }

    private static string? NullIfBlank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static ErrorEnvelope InvalidKey(string? value) => new("invalid_advance_key", $"'{value}' is not an advanceable characteristic.", "key");

    private static ErrorEnvelope MissingField(string field) => new($"missing_{field}", $"{field} is required for this purchase kind.", field);

    // ---- writing outcomes into the document (AD-13: the engine decided; this writes it down) ------

    /// <summary>Writes a successful non-entry purchase and appends its log entry to the current career.</summary>
    internal static void Apply(JsonObject document, JsonObject currentEntry, AdvancePurchase purchase, AdvanceOutcome outcome)
    {
        var source = $"career:{currentEntry["careerSlug"]!.GetValue<string>()}";
        switch (purchase)
        {
            case AdvancePurchase.CharacteristicAdvance c:
                SetAdvance(document, currentEntry, c.Key, outcome.UpdatedAdvanceTotal!.Value);
                break;
            case AdvancePurchase.FreeAdvance f:
                SetAdvance(document, currentEntry, f.Key, outcome.UpdatedAdvanceTotal!.Value);
                document["freeAdvance"] = f.Key.ToString();
                break;
            case AdvancePurchase.SkillPurchase s:
                AddSkill(document, s.Skill, source);
                break;
            case AdvancePurchase.SpecialTraining { Kind: SpecialTrainingKind.Skill } st:
                AddSkill(document, new SkillRef(st.TargetSlug, st.Spec), source);
                break;
            case AdvancePurchase.SkillMastery m:
                FindSkill(document, m.Skill)!["mastery"] = outcome.UpdatedMastery!.Value;
                break;
            case AdvancePurchase.TalentPurchase t:
                AddTalent(document, t.TalentSlug, source);
                break;
            case AdvancePurchase.SpecialTraining st:
                AddTalent(document, st.TargetSlug, source);
                break;
        }

        if (outcome.Logged is { } logged)
        {
            currentEntry["purchases"]!.AsArray().Add(AdvancementStateLoader.WritePurchase(logged));
        }
    }

    /// <summary>What a career entry writes, resolved before anything is written so a missing pick changes nothing.</summary>
    private sealed record EntryChoices(List<NpcChoiceGroupOptionDto> Trappings, List<SkillRef> Skills, List<string> Talents);

    /// <summary>A single-option group resolves itself; a group with alternatives takes <c>picks[key]</c>.
    /// Skill and talent groups count only for a creature career (a fixed package, decided 16) -- an ordinary
    /// career's skills and talents are bought one by one.</summary>
    private static (EntryChoices? Choices, ErrorEnvelope? Error) ResolveEntry(
        LoadedCareer target, IReadOnlyDictionary<string, IReadOnlyList<PickDto>>? picks)
    {
        IReadOnlyList<PickDto> Picked(string key) => picks?.GetValueOrDefault(key) ?? [];
        ErrorEnvelope Missing(string key, IEnumerable<string> labels) => MissingPick(target, key, labels);

        var (trappings, trappingError) = ResolveTrappings(target, picks);
        if (trappingError is not null)
        {
            return (null, trappingError);
        }

        var skills = new List<SkillRef>();
        var talents = new List<string>();
        if (!target.Summary.IsCreature)
        {
            return (new EntryChoices(trappings!, skills, talents), null);
        }

        foreach (var g in target.Summary.SkillGroups)
        {
            var key = $"skill:{g.GroupIndex}";
            // ponytail: an "any two" option takes every valid pick sent, not exactly two -- the Rules
            // group count is internal; enforce it here if the picker ever lets a short list through.
            List<SkillRef> chosen = g.Options is [{ WildcardCount: 0 } only]
                ? [only]
                : [.. Picked(key).Select(p => MatchSkill(g, p)).OfType<SkillRef>()];
            if (chosen.Count == 0)
            {
                return (null, Missing(key, g.Options.Select(o => target.Labels.GetValueOrDefault(AdvancementStateLoader.SkillKey(o), o.Slug))));
            }

            skills.AddRange(chosen);
        }

        foreach (var g in target.Summary.TalentGroups)
        {
            var key = $"talent:{g.GroupIndex}";
            var talent = g.Options.Count == 1 ? g.Options[0] : g.Options.FirstOrDefault(o => Picked(key).Any(p => p.Slug == o));
            if (talent is null)
            {
                return (null, Missing(key, g.Options.Select(o => target.Labels.GetValueOrDefault(AdvancementStateLoader.TalentKey(o), o))));
            }

            talents.Add(talent);
        }

        return (new EntryChoices(trappings!, skills, talents), null);
    }

    private static ErrorEnvelope MissingPick(LoadedCareer target, string key, IEnumerable<string> labels) =>
        new("career-pick-missing", $"{target.Summary.Name} needs a choice: {string.Join(" or ", labels)}.", key);

    /// <summary>A career's trappings: a single-option group resolves itself, a group with alternatives takes <c>picks[key]</c>.</summary>
    private static (List<NpcChoiceGroupOptionDto>? Trappings, ErrorEnvelope? Error) ResolveTrappings(
        LoadedCareer target, IReadOnlyDictionary<string, IReadOnlyList<PickDto>>? picks)
    {
        var trappings = new List<NpcChoiceGroupOptionDto>();
        foreach (var (index, options) in target.TrappingGroups)
        {
            var key = $"trapping:{index}";
            var picked = picks?.GetValueOrDefault(key) ?? [];
            var option = options.Count == 1 ? options[0] : options.FirstOrDefault(o => picked.Any(p => p.Slug == o.Slug));
            if (option is null)
            {
                return (null, MissingPick(target, key, options.Select(o => o.Label)));
            }

            trappings.Add(option);
        }

        return (trappings, null);
    }

    /// <summary>The group option a skill pick names: an exact option, or an "any N" option with the spec typed.</summary>
    private static SkillRef? MatchSkill(SkillGroup group, PickDto pick)
    {
        var option = group.Options.FirstOrDefault(o => o.Slug == pick.Slug &&
            (o.WildcardCount > 0 ? !string.IsNullOrWhiteSpace(pick.Spec) : pick.Spec is null || o.Equals(new SkillRef(pick.Slug, pick.Spec))));
        return option is null ? null : option.WildcardCount > 0 ? new SkillRef(pick.Slug, pick.Spec!.Trim()) : option;
    }

    /// <summary>Closes the current entry (completed when everything in it was taken), opens the new one, and
    /// writes the new career's trappings. A creature career also gives its whole package: the flat advances
    /// (recorded as the entry's <c>advancesTaken</c>, never logged as purchases) and its skills and talents.</summary>
    private static void EnterCareer(JsonObject document, LoadedAdvancement loaded, LoadedCareer target, EntryChoices choices)
    {
        loaded.CurrentEntry["completed"] = Progress.Of(loaded.State).Completed;

        var taken = new JsonObject();
        if (target.Summary.IsCreature)
        {
            var advances = document["advances"]!.AsObject();
            foreach (var (stat, value) in target.CreatureBonus)
            {
                advances[stat] = (advances[stat]?.GetValue<int>() ?? 0) + value;
                taken[stat] = value;
            }

            var source = $"career:{target.Summary.Slug}";
            foreach (var skill in choices.Skills.Where(s => FindSkill(document, s) is null))
            {
                AddSkill(document, skill, source);
            }

            foreach (var talent in choices.Talents.Where(t => !document["talents"]!.AsArray().Any(h => h?["talentSlug"]?.GetValue<string>() == t)))
            {
                AddTalent(document, talent, source);
            }
        }

        document["careerHistory"]!.AsArray().Add(new JsonObject
        {
            ["careerSlug"] = target.Summary.Slug,
            ["completed"] = false,
            ["advancesTaken"] = taken,
            ["purchases"] = new JsonArray(),
        });
        CareerTrappings.Add(document, choices.Trappings);
    }

    /// <summary>Reverses one logged purchase of the current career: what it gave, its xp, and its log entry.</summary>
    internal static void UndoPurchase(JsonObject document, JsonObject currentEntry, int index, LoggedPurchase purchase)
    {
        var skill = new SkillRef(purchase.Target, purchase.Spec);
        switch (purchase.Kind)
        {
            case PurchaseKind.Characteristic:
                var key = Enum.Parse<AdvanceKey>(purchase.Target);
                Lower(document["advances"]!.AsObject(), key);
                Lower(currentEntry["advancesTaken"]!.AsObject(), key);
                break;
            case PurchaseKind.Skill or PurchaseKind.SpecialTrainingSkill:
                document["skills"]!.AsArray().Remove(FindSkill(document, skill));
                break;
            case PurchaseKind.Mastery when FindSkill(document, skill) is { } row: // a row edited away leaves only the refund
                row["mastery"] = Math.Max(0, row["mastery"]!.GetValue<int>() - 10);
                break;
            case PurchaseKind.Talent or PurchaseKind.SpecialTrainingTalent:
                var talents = document["talents"]!.AsArray();
                talents.Remove(talents.FirstOrDefault(t => t?["talentSlug"]?.GetValue<string>() == purchase.Target));
                break;
        }

        AddSpent(document, -purchase.Xp);
        currentEntry["purchases"]!.AsArray().RemoveAt(index);
    }

    /// <summary>One step off an advance total; the key goes when it reaches 0.</summary>
    private static void Lower(JsonObject advances, AdvanceKey key)
    {
        var left = (advances[key.ToString()]?.GetValue<int>() ?? 0) - AdvanceKeys.StepFor(key);
        if (left > 0)
        {
            advances[key.ToString()] = left;
        }
        else
        {
            advances.Remove(key.ToString());
        }
    }

    /// <summary>Current wounds never sit above the Wounds characteristic an undo leaves (e.g. Hardy undone at full wounds).</summary>
    private static async Task ClampWoundsAsync(RulesDbContext rulesDb, JsonObject document, CancellationToken ct)
    {
        if ((await CharacterProfile.CurrentAsync(rulesDb, document, ct))["W"] is int max
            && document["state"]?["wounds"] is JsonValue wounds && wounds.GetValue<int>() > max)
        {
            document["state"]!["wounds"] = max;
        }
    }

    internal static void AddSpent(JsonObject document, int xp)
    {
        var record = document["xp"]!.AsObject();
        record["spent"] = (record["spent"]?.GetValue<int>() ?? 0) + xp;
    }

    private static void SetAdvance(JsonObject document, JsonObject currentEntry, AdvanceKey key, int updatedTotal)
    {
        document["advances"]!.AsObject()[key.ToString()] = updatedTotal;
        var taken = currentEntry["advancesTaken"]!.AsObject();
        taken[key.ToString()] = (taken[key.ToString()]?.GetValue<int>() ?? 0) + AdvanceKeys.StepFor(key);
    }

    internal static JsonObject? FindSkill(JsonObject document, SkillRef skill) =>
        document["skills"]!.AsArray().OfType<JsonObject>().FirstOrDefault(s =>
            new SkillRef(s["skillSlug"]!.GetValue<string>(), s["spec"]?.GetValue<string>()).Equals(skill));

    private static void AddSkill(JsonObject document, SkillRef skill, string source) =>
        document["skills"]!.AsArray().Add(new JsonObject { ["skillSlug"] = skill.Slug, ["spec"] = skill.Spec, ["mastery"] = 0, ["source"] = source });

    private static void AddTalent(JsonObject document, string talentSlug, string source) =>
        document["talents"]!.AsArray().Add(new JsonObject { ["talentSlug"] = talentSlug, ["times"] = 1, ["source"] = source });

    // ---- the projection on the wire ---------------------------------------------------------------

    internal static AdvancementDto Project(LoadedAdvancement loaded, JsonObject document)
    {
        var state = loaded.State;
        var progress = Progress.Of(state);
        var labels = loaded.Current.Labels;
        var history = (document["careerHistory"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        var xp = state.Character.IsNpc ? null : new XpDto(state.Xp.Total, state.Xp.Spent, state.Xp.Available);

        string SkillLabel(SkillRef skill, IReadOnlyList<SkillRef> groupOptions)
        {
            if (labels.TryGetValue(AdvancementStateLoader.SkillKey(skill), out var label))
            {
                return label;
            }

            // A spec taken under an "any N" option: the option's skill name with the spec typed.
            var wildcard = groupOptions.FirstOrDefault(o => o.WildcardCount > 0 && o.Slug == skill.Slug);
            var wildcardLabel = wildcard is null ? null : labels.GetValueOrDefault(AdvancementStateLoader.SkillKey(wildcard));
            var name = wildcardLabel is null ? skill.Slug : wildcardLabel[..Math.Max(0, wildcardLabel.LastIndexOf(" (", StringComparison.Ordinal))];
            return skill.Spec is null ? name : $"{name} ({skill.Spec})";
        }

        OptionProgressDto Option(OptionProgress o, IReadOnlyList<SkillRef> groupOptions) => new(
            o.Skill?.Slug ?? o.TalentSlug!, o.Skill?.Spec,
            o.Skill is { } skill
                ? SkillLabel(skill, groupOptions) + (o.Mastery > 0 ? $" +{o.Mastery}%" : "")
                : labels.GetValueOrDefault(AdvancementStateLoader.TalentKey(o.TalentSlug!), o.TalentSlug!),
            Camel(o.Status.ToString()), o.BuyKind is { } kind ? Camel(kind.ToString()) : null, o.Cost, o.Affordable, o.UndoIndex,
            o.Skill?.WildcardCount > 0);

        var skillOptions = state.CurrentCareer.SkillGroups.ToDictionary(g => $"skill:{g.GroupIndex}", g => g.Options);

        return new AdvancementDto(
            state.CurrentCareer.Slug, state.CurrentCareer.Name, state.CurrentCareer.IsCreature, xp,
            CreationLock.IsLocked(loaded.CareerCount, loaded.LoggedCount, state.Xp.Spent, loaded.LoggedXp),
            CreationChoicesOpen(loaded),
            [.. progress.Characteristics.Select(c => new CharacteristicProgressDto(c.Key.ToString(), c.Ceiling, c.Taken, c.Cost, c.CanBuy, c.Affordable, c.UndoIndex, AdvanceKeys.StepFor(c.Key)))],
            [.. progress.Skills.Select(g => new GroupProgressDto(g.Key, g.Satisfied, g.Needed, [.. g.Options.Select(o => Option(o, skillOptions.GetValueOrDefault(g.Key, [])))]))],
            [.. progress.Talents.Select(g => new GroupProgressDto(g.Key, g.Satisfied, g.Needed, [.. g.Options.Select(o => Option(o, []))]))],
            [.. progress.SpecialTraining.Select(p => new PurchaseDto(p.Index, Camel(p.Purchase.Kind.ToString()), p.Purchase.Target, p.Purchase.Spec, p.Purchase.Xp))],
            progress.Taken, progress.Total, progress.Completed,
            new FinishQuoteDto(progress.Finish.Advances, progress.Finish.Skills, progress.Finish.Talents, progress.Finish.Xp),
            [.. history.Select((h, i) =>
            {
                var slug = h["careerSlug"]!.GetValue<string>();
                var status = i == history.Count - 1 ? "current" : h["completed"]?.GetValue<bool>() == true ? "completed" : "left";
                return new CareerHistoryDto(slug, loaded.CareerNames.GetValueOrDefault(slug, slug), status);
            })],
            loaded.Profile,
            CreationLock.Note(loaded.CareerCount, loaded.LoggedCount, state.Xp.Spent, loaded.LoggedXp, state.CurrentCareer.Name),
            loaded.Starting.TrappingGroups.Count > 0
                && !loaded.Starting.TrappingGroups.SelectMany(g => g.Options).Any(o => CareerTrappings.Holds(document, o)));
    }

    private static string Camel(string name) => char.ToLowerInvariant(name[0]) + name[1..];
}
