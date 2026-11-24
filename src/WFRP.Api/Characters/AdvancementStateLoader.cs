using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules;
using WFRP.Api.Endpoints.Npcs;
using WFRP.Rules;
using WFRP.Rules.Advancement;
using WFRP.Rules.Derived;

namespace WFRP.Api.Characters;

/// <summary>A career as the engine judges it, plus the display labels of its group options
/// (keyed <c>skill:{slug}|{spec, lower-case}</c> / <c>talent:{slug}</c>) and its trapping groups.</summary>
internal sealed record LoadedCareer(
    CareerSummary Summary,
    IReadOnlyDictionary<string, string> Labels,
    IReadOnlyList<(int GroupIndex, List<NpcChoiceGroupOptionDto> Options)> TrappingGroups,
    IReadOnlyDictionary<string, int> CreatureBonus);

/// <summary>Everything the advancement endpoints need from one saved character: the engine state for
/// its current career, the starting career (creation choices), and the purchase-log totals the lock reads.</summary>
internal sealed record LoadedAdvancement(
    AdvancementState State,
    LoadedCareer Current,
    LoadedCareer Starting,
    JsonObject CurrentEntry,
    int CareerCount,
    int LoggedCount,
    int LoggedXp,
    bool FreeAdvanceTaken,
    IReadOnlyDictionary<string, string> CareerNames,
    IReadOnlyList<ProfileRowDto> Profile);

/// <summary>
/// Projects a saved character document plus rules rows into <see cref="WFRP.Rules.Advancement"/>'s plain
/// values (AD-1, AD-13: this reads, the engine judges). Career groups come from the same choice specs
/// the creation steps use, so group indices match the creation picks.
/// </summary>
internal static class AdvancementStateLoader
{
    public static string SkillKey(SkillRef skill) => $"skill:{skill.Slug}|{skill.Spec?.ToLowerInvariant()}";

    public static string TalentKey(string slug) => $"talent:{slug}";

    /// <summary>An ordinary career, else a creature career, else null. <paramref name="saved"/>: a career the character
    /// already holds, which resolves whatever books are switched off (AD-10); a career to enter respects the filter.</summary>
    public static async Task<LoadedCareer?> CareerAsync(RulesDbContext db, string slug, bool saved, CancellationToken ct)
    {
        var career = await (saved ? db.Careers.IgnoreQueryFilters() : db.Careers)
            .Include(c => c.Advances).Include(c => c.Exits).ThenInclude(e => e.ToCareer)
            .FirstOrDefaultAsync(c => c.Slug == slug, ct);
        if (career is not null)
        {
            var specs = await NpcGenerationEndpoints.CareerChoiceSpecsAsync(db, slug, ct, ignoreBookFilter: saved) ?? [];
            var summary = Summary(career.Slug, career.Name, career.Type == "Advanced" ? CareerTier.Advanced : CareerTier.Basic,
                [.. career.Exits.Select(e => e.ToCareer.Slug)], career.Advances.Select(a => (a.Stat, a.Value)), specs,
                career.RaceRestriction is null ? null : System.Text.Json.JsonSerializer.Deserialize<string[]>(career.RaceRestriction),
                career.RequiresInsanity, isCreature: false, vampireOnly: false);
            return new LoadedCareer(summary, Labels(specs), Trappings(specs), new Dictionary<string, int>());
        }

        var creature = await (saved ? db.CreatureCareers.IgnoreQueryFilters() : db.CreatureCareers)
            .Include(c => c.Advances).Include(c => c.Exits)
            .FirstOrDefaultAsync(c => c.Slug == slug, ct);
        if (creature is null)
        {
            return null;
        }

        var creatureSpecs = await CreatureCareerProjection.ChoiceSpecsAsync(db, slug, ct, ignoreBookFilter: saved) ?? [];
        // A creature career is a fixed package (decided 16): its scheme is empty, so nothing in it is buyable.
        var creatureSummary = Summary(creature.Slug, creature.Name, CareerTier.Basic, [], [], creatureSpecs, null, false,
            isCreature: true, vampireOnly: creature.VampireOnly);
        return new LoadedCareer(creatureSummary, Labels(creatureSpecs), Trappings(creatureSpecs),
            creature.Advances.ToDictionary(a => a.Stat, a => a.Value));
    }

    /// <summary>Every career the picker judges, one query per table: entry facts only (no scheme, no skill or
    /// talent groups -- the engine's entry check reads neither) plus trapping groups. Creature careers only on request.</summary>
    public static async Task<List<LoadedCareer>> EntryCandidatesAsync(RulesDbContext db, bool includeCreature, CancellationToken ct)
    {
        var none = new Dictionary<string, string>();
        var noBonus = new Dictionary<string, int>();
        var careers = await db.Careers.AsNoTracking().AsSplitQuery()
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Trapping)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Weapon)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Armour)
            .ToListAsync(ct);
        var result = careers.Select(c => new LoadedCareer(
            Summary(c.Slug, c.Name, c.Type == "Advanced" ? CareerTier.Advanced : CareerTier.Basic, [], [], [],
                c.RaceRestriction is null ? null : System.Text.Json.JsonSerializer.Deserialize<string[]>(c.RaceRestriction),
                c.RequiresInsanity, isCreature: false, vampireOnly: false),
            none, TrappingGroups(c.TrappingOptions.Select(o => (o.GroupIndex, CreatureCareerProjection.TrappingOption(o.Text, o.Items, o.Remainder, o.Quantity)))),
            noBonus)).ToList();
        if (!includeCreature)
        {
            return result;
        }

        var creatures = await db.CreatureCareers.AsNoTracking().AsSplitQuery()
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Trapping)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Weapon)
            .Include(c => c.TrappingOptions).ThenInclude(o => o.Items).ThenInclude(i => i.Armour)
            .ToListAsync(ct);
        result.AddRange(creatures.Select(c => new LoadedCareer(
            Summary(c.Slug, c.Name, CareerTier.Basic, [], [], [], null, false, isCreature: true, vampireOnly: c.VampireOnly),
            none, TrappingGroups(c.TrappingOptions.Select(o => (o.GroupIndex, CreatureCareerProjection.TrappingOption(o.Text, o.Items, o.Remainder, o.Quantity)))),
            noBonus)));
        return result;
    }

    private static List<(int GroupIndex, List<NpcChoiceGroupOptionDto> Options)> TrappingGroups(
        IEnumerable<(int GroupIndex, NpcChoiceGroupOptionDto Option)> rows) =>
        [.. rows.GroupBy(r => r.GroupIndex).OrderBy(g => g.Key).Select(g => (g.Key, g.Select(r => r.Option).ToList()))];

    public static async Task<Result<LoadedAdvancement>> LoadAsync(RulesDbContext db, JsonObject document, CancellationToken ct)
    {
        var history = (document["careerHistory"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        if (history.Count == 0)
        {
            return Result<LoadedAdvancement>.Refuse("no_current_career", "This character has no current career to advance from.", "careerHistory");
        }

        var slugs = history.Select(h => h["careerSlug"]!.GetValue<string>()).ToList();
        var current = await CareerAsync(db, slugs[^1], saved: true, ct);
        var starting = slugs.Count == 1 ? current : await CareerAsync(db, slugs[0], saved: true, ct);
        if (current is null || starting is null)
        {
            var missing = current is null ? slugs[^1] : slugs[0];
            return Result<LoadedAdvancement>.Refuse("unresolved_reference", $"'{missing}' does not resolve to a career row.", "careerHistory.careerSlug");
        }

        var logs = history.Select(h => (h["purchases"] as JsonArray ?? []).OfType<JsonObject>().Select(ReadPurchase).ToList()).ToList();
        var (facts, loreLabels) = await FactsAsync(db, document, ct);
        // An Arcane Lore's skill gets its own chip (decided 20) but sits in no career group: label it from the rules DB.
        current = current with { Labels = loreLabels.Concat(current.Labels).GroupBy(l => l.Key).ToDictionary(g => g.Key, g => g.Last().Value) };
        var state = new AdvancementState(
            ReadAdvances(document), current.Summary,
            new XpState(Int(document["xp"]?["total"]), Int(document["xp"]?["spent"])),
            facts, logs[^1], IsStartingCareer: history.Count == 1);

        var names = await SavedCharacterResolver.CareerNamesAsync(db, [.. slugs.Distinct()], ct);

        return Result<LoadedAdvancement>.Success(new LoadedAdvancement(
            state, current, starting, history[^1], history.Count,
            logs.Sum(l => l.Count), logs.Sum(l => l.Sum(p => p.Xp)), document["freeAdvance"] is JsonValue,
            names, await ProfileAsync(db, document, current, ct)));
    }

    /// <summary>The profile table's rows: Advance is the current career's ceilings, or a creature career's package.</summary>
    private static async Task<IReadOnlyList<ProfileRowDto>> ProfileAsync(RulesDbContext db, JsonObject document, LoadedCareer current, CancellationToken ct)
    {
        var held = CharacterProfile.HeldTalents(document).ToList();
        var slugs = held.Select(t => t.Slug).Distinct().ToList();
        var rows = await db.Talents.IgnoreQueryFilters().Include(t => t.ProfileBonuses)
            .Where(t => slugs.Contains(t.Slug) && t.ProfileBonuses.Any()).ToListAsync(ct);
        var baseValues = document["baseCharacteristics"] as JsonObject;
        var rolled = (baseValues ?? []).ToDictionary(p => p.Key, p => p.Value is JsonValue v && v.TryGetValue<int>(out var i) ? i : (int?)null);
        var ceilings = current.Summary.IsCreature
            ? current.CreatureBonus
            : current.Summary.Scheme.Ceilings.ToDictionary(c => c.Key.ToString(), c => c.Value);
        return ProfileTable.Rows(
            rolled, StartingProfile.BonusesFor(held, CharacterProfile.Catalog(rows)), rows.ToDictionary(t => t.Slug, t => t.Name),
            ReadAdvances(document).ToDictionary(a => a.Key.ToString(), a => a.Value), ceilings);
    }

    public static LoggedPurchase ReadPurchase(JsonObject item) => new(
        Enum.Parse<PurchaseKind>(item["kind"]!.GetValue<string>(), ignoreCase: true),
        item["target"]!.GetValue<string>(), item["spec"]?.GetValue<string>(), item["xp"]!.GetValue<int>());

    public static JsonObject WritePurchase(LoggedPurchase purchase) => new()
    {
        ["kind"] = char.ToLowerInvariant(purchase.Kind.ToString()[0]) + purchase.Kind.ToString()[1..],
        ["target"] = purchase.Target,
        ["spec"] = purchase.Spec,
        ["xp"] = purchase.Xp,
    };

    public static Dictionary<AdvanceKey, int> ReadAdvances(JsonObject document)
    {
        var result = new Dictionary<AdvanceKey, int>();
        foreach (var (key, value) in document["advances"] as JsonObject ?? [])
        {
            if (Enum.TryParse<AdvanceKey>(key, out var advanceKey) && value is JsonValue v && v.TryGetValue<int>(out var amount))
            {
                result[advanceKey] = amount;
            }
        }

        return result;
    }

    private static async Task<(CharacterFacts Facts, Dictionary<string, string> LoreLabels)> FactsAsync(RulesDbContext db, JsonObject document, CancellationToken ct)
    {
        var skills = (document["skills"] as JsonArray ?? []).OfType<JsonObject>()
            .Select(s => new KnownSkill(new SkillRef(s["skillSlug"]!.GetValue<string>(), s["spec"]?.GetValue<string>()), Int(s["mastery"])))
            .ToList();
        var talents = (document["talents"] as JsonArray ?? []).OfType<JsonObject>()
            .Select(t => t["talentSlug"]!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);

        // Arcane Lore exception (decided 20): talent arcane-lore-{x} knows lore the-lore-of-{x}.
        var loreSlugs = talents.Where(t => t.StartsWith("arcane-lore-", StringComparison.Ordinal))
            .Select(t => "the-lore-of-" + t["arcane-lore-".Length..]).ToList();
        var loreSkills = loreSlugs.Count == 0 ? [] : await db.Lores.IgnoreQueryFilters().Where(l => loreSlugs.Contains(l.Slug) && l.LoreSkill != null)
            .Select(l => new { l.LoreSkill!.Slug, l.LoreSkill.Name, l.LoreSkillSpecialisation }).ToListAsync(ct);

        var loreLabels = LoreLabels(loreSkills.Select(l => (l.Slug, l.Name, l.LoreSkillSpecialisation)));
        return (new CharacterFacts(
            document["race"]?.GetValue<string>() ?? "",
            document["kind"]?.GetValue<string>() == "npc",
            document["vampire"] is JsonObject,
            (document["insanities"] as JsonArray)?.Count > 0,
            skills, talents,
            loreSkills.Select(l => new SkillRef(l.Slug, l.LoreSkillSpecialisation)).ToHashSet()), loreLabels);
    }

    /// <summary>Two lores can share one skill+spec; the first label wins.</summary>
    internal static Dictionary<string, string> LoreLabels(IEnumerable<(string Slug, string Name, string? Spec)> loreSkills)
    {
        var labels = new Dictionary<string, string>();
        foreach (var (slug, name, spec) in loreSkills)
            labels.TryAdd(SkillKey(new SkillRef(slug, spec)), spec is null ? name : $"{name} ({spec})");
        return labels;
    }

    private static CareerSummary Summary(
        string slug, string name, CareerTier tier, HashSet<string> exits, IEnumerable<(string Stat, int Value)> advances,
        List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)> specs,
        string[]? races, bool requiresInsanity, bool isCreature, bool vampireOnly)
    {
        var ceilings = new Dictionary<AdvanceKey, int>();
        foreach (var (stat, value) in advances)
        {
            if (Enum.TryParse<AdvanceKey>(stat, out var key))
            {
                ceilings[key] = value;
            }
        }

        return new CareerSummary(slug, name, tier, exits, new CareerScheme(ceilings),
            [.. specs.Where(s => s.Kind == "skill").Select(s => new SkillGroup(s.GroupIndex, [.. s.Options.Select(o => new SkillRef(o.Slug, o.Specialisation))]))],
            [.. specs.Where(s => s.Kind == "talent").Select(s => new TalentGroup(s.GroupIndex, [.. s.Options.Select(o => o.Slug)]))],
            races?.ToHashSet(StringComparer.Ordinal), requiresInsanity, isCreature, vampireOnly);
    }

    private static Dictionary<string, string> Labels(List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)> specs)
    {
        var labels = new Dictionary<string, string>();
        foreach (var (kind, _, options) in specs.Where(s => s.Kind is "skill" or "talent"))
        {
            foreach (var o in options)
            {
                labels.TryAdd(kind == "skill" ? SkillKey(new SkillRef(o.Slug, o.Specialisation)) : TalentKey(o.Slug), o.Label);
            }
        }

        return labels;
    }

    private static List<(int GroupIndex, List<NpcChoiceGroupOptionDto> Options)> Trappings(
        List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)> specs) =>
        [.. specs.Where(s => s.Kind == "trapping").Select(s => (s.GroupIndex, s.Options))];

    private static int Int(JsonNode? node) => node is JsonValue v && v.TryGetValue<int>(out var i) ? i : 0;
}
