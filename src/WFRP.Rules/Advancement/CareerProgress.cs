namespace WFRP.Rules.Advancement;

/// <summary>How a career item stands for the character: still buyable, bought in this career
/// (undoable), held from before (locked), or an alternative of a group already satisfied.</summary>
public enum ItemStatus { Open, TakenThisCareer, TakenEarlier, Closed }

/// <summary>One characteristic of the current career's scheme. <c>Taken</c> is the total advance
/// above the Starting Profile; <c>UndoIndex</c> points at the latest step bought in this career.</summary>
public sealed record CharacteristicProgress(AdvanceKey Key, int Ceiling, int Taken, int Cost, bool CanBuy, bool Affordable, int? UndoIndex);

/// <summary>One option of a skill or talent group. <c>BuyKind</c> is set only when it can be bought
/// now (a skill, its mastery, or a talent).</summary>
public sealed record OptionProgress(SkillRef? Skill, string? TalentSlug, ItemStatus Status, PurchaseKind? BuyKind, int Cost, bool Affordable, int? UndoIndex,
    int Mastery = 0);

/// <summary>A skill or talent group; <c>Key</c> is <c>skill:{GroupIndex}</c> / <c>talent:{GroupIndex}</c>,
/// the key Finish career's picks use. <c>Needed</c> is 1, or N for an "any N" wildcard.</summary>
public sealed record GroupProgress(string Key, bool Satisfied, int Needed, IReadOnlyList<OptionProgress> Options);

/// <summary>A logged purchase with its position in the current career's log (the undo address).</summary>
public sealed record IndexedPurchase(int Index, LoggedPurchase Purchase);

/// <summary>What Finish career would buy: open characteristic steps, skills, talents, and their xp.</summary>
public sealed record FinishQuote(int Advances, int Skills, int Talents, int Xp);

/// <summary>Everything the Advancement tab shows for the current career, all decided here (AD-13).</summary>
public sealed record CareerProgress(
    IReadOnlyList<CharacteristicProgress> Characteristics,
    IReadOnlyList<GroupProgress> Skills,
    IReadOnlyList<GroupProgress> Talents,
    IReadOnlyList<IndexedPurchase> SpecialTraining,
    int Taken,
    int Total,
    bool Completed,
    FinishQuote Finish);

/// <summary>A Finish career (or career entry) choice for a group: a skill (with its spec), a talent
/// slug, or a trapping option slug.</summary>
public sealed record Pick(string Slug, string? Spec);

/// <summary>The "what is open" projection over <see cref="AdvancementEngine"/>: every flag comes from
/// asking the engine itself, so the projection can never disagree with what a purchase would do.</summary>
public static class Progress
{
    private const int StepCost = 100;

    public static CareerProgress Of(AdvancementState state)
    {
        var career = state.CurrentCareer;
        var facts = state.Character;
        var ample = state with { Xp = new XpState(int.MaxValue / 2, 0) };
        var cost = facts.IsNpc ? 0 : StepCost;
        var affordable = facts.IsNpc || cost <= state.Xp.Available;
        bool Legal(AdvancePurchase p) => !career.IsCreature && AdvancementEngine.Advance(ample, p).IsSuccess;
        int? LastIndex(Func<LoggedPurchase, bool> match) =>
            state.CurrentPurchases.Select((p, i) => (p, i)).LastOrDefault(x => match(x.p)) is { p: not null } hit ? hit.i : null;

        var characteristics = career.Scheme.Ceilings
            .Where(c => c.Value > 0).OrderBy(c => c.Key)
            .Select(c =>
            {
                var canBuy = Legal(new AdvancePurchase.CharacteristicAdvance(c.Key));
                return new CharacteristicProgress(c.Key, c.Value, state.AdvanceFor(c.Key), cost, canBuy, canBuy && affordable,
                    LastIndex(p => p.Kind == PurchaseKind.Characteristic && p.Target == c.Key.ToString()));
            })
            .ToList();

        OptionProgress SkillOption(SkillRef skill, bool groupSatisfied)
        {
            var bought = LastIndex(p => p.Kind is PurchaseKind.Skill or PurchaseKind.SpecialTrainingSkill or PurchaseKind.Mastery
                && new SkillRef(p.Target, p.Spec).Equals(skill));
            if (facts.Known(skill) is { } known)
            {
                Result<AdvanceOutcome>? masteryBuy = career.IsCreature ? null : AdvancementEngine.Advance(ample, new AdvancePurchase.SkillMastery(skill));
                var mastery = masteryBuy is { IsSuccess: true } masteryOk ? masteryOk.Value.UpdatedMastery : null;
                return bought is not null ? Option(skill, null, ItemStatus.TakenThisCareer, null, bought) with { Mastery = known.Mastery }
                    : mastery is int reaches ? Option(skill, null, ItemStatus.Open, PurchaseKind.Mastery, null) with { Mastery = reaches }
                    : Option(skill, null, ItemStatus.TakenEarlier, null, null) with { Mastery = known.Mastery };
            }

            return !groupSatisfied && Legal(new AdvancePurchase.SkillPurchase(skill))
                ? Option(skill, null, ItemStatus.Open, PurchaseKind.Skill, null)
                : Option(skill, null, ItemStatus.Closed, null, null);
        }

        OptionProgress Option(SkillRef? skill, string? talent, ItemStatus status, PurchaseKind? buy, int? undo) =>
            new(skill, talent, status, buy, buy is null ? 0 : cost, buy is not null && affordable, undo);

        var skills = career.SkillGroups.Select(g =>
        {
            var satisfied = Groups.Satisfied(g, facts.Skills);
            var options = g.Options.SelectMany(o => o.WildcardCount == 0
                ? [SkillOption(o, satisfied)]
                : facts.Skills.Where(s => s.Skill.Slug == o.Slug).Select(s => SkillOption(s.Skill, satisfied))
                    .Concat(satisfied || career.IsCreature ? [] : [Option(o, null, ItemStatus.Open, PurchaseKind.Skill, null)]))
                .ToList();
            return new GroupProgress($"skill:{g.GroupIndex}", satisfied, Needed(g), options);
        }).ToList();

        var talents = career.TalentGroups.Select(g =>
        {
            var satisfied = Groups.Satisfied(g, facts.Talents);
            var options = g.Options.Select(t =>
            {
                var bought = LastIndex(p => p.Kind is PurchaseKind.Talent or PurchaseKind.SpecialTrainingTalent && p.Target == t);
                return facts.Talents.Contains(t)
                    ? Option(null, t, bought is null ? ItemStatus.TakenEarlier : ItemStatus.TakenThisCareer, null, bought)
                    : !satisfied && Legal(new AdvancePurchase.TalentPurchase(t))
                        ? Option(null, t, ItemStatus.Open, PurchaseKind.Talent, null)
                        : Option(null, t, ItemStatus.Closed, null, null);
            }).ToList();
            return new GroupProgress($"talent:{g.GroupIndex}", satisfied, 1, options);
        }).ToList();

        var specialTraining = state.CurrentPurchases
            .Select((p, i) => new IndexedPurchase(i, p))
            .Where(x => x.Purchase.Kind is PurchaseKind.SpecialTrainingSkill or PurchaseKind.SpecialTrainingTalent)
            .ToList();

        var stepsTotal = characteristics.Sum(c => c.Ceiling / AdvanceKeys.StepFor(c.Key));
        var stepsTaken = characteristics.Sum(c => Math.Min(c.Taken, c.Ceiling) / AdvanceKeys.StepFor(c.Key));
        var skillTaken = career.SkillGroups.Sum(g => Held(g, facts.Skills));
        var talentTaken = talents.Sum(g => g.Satisfied ? 1 : 0);
        var total = stepsTotal + skills.Sum(g => g.Needed) + talents.Count;
        var taken = stepsTaken + skillTaken + talentTaken;

        if (career.IsCreature)
        {
            return new CareerProgress(characteristics, skills, talents, specialTraining, total, total, true, new FinishQuote(0, 0, 0, 0));
        }

        // Arcane Lore exception (decided 20): each lore skill the career doesn't offer gets its own chip, so it can
        // be bought and undone like a career option. Needed 0: outside the totals and Finish. A wildcard group
        // offers it only while it can still take it (open) or already lists it (known); a full one can't.
        bool Offers(SkillGroup g, SkillRef s) => g.Options.Any(o => o.Equals(s)
            || (Groups.Matches(o, s) && (facts.Known(s) is not null || !Groups.Satisfied(g, facts.Skills))));
        skills.AddRange(facts.ArcaneLoreSkills
            .Where(s => !career.SkillGroups.Any(g => Offers(g, s)))
            .OrderBy(s => s.Slug, StringComparer.Ordinal).ThenBy(s => s.Spec, StringComparer.Ordinal)
            .Select((s, i) => new GroupProgress($"skill:arcane:{i}", false, 0, [SkillOption(s, false)])));

        var openSteps = stepsTotal - stepsTaken;
        var openSkills = skills.Sum(g => g.Needed) - skillTaken;
        var openTalents = talents.Count - talentTaken;
        return new CareerProgress(characteristics, skills, talents, specialTraining, taken, total, taken == total,
            new FinishQuote(openSteps, openSkills, openTalents, (openSteps + openSkills + openTalents) * cost));
    }

    /// <summary>Buying is blocked until every creation choice is made (decided 17): the Free Advance and
    /// every skill and talent group of the starting career. Trapping groups never block (decided 7). A creature
    /// career has no Free Advance (its scheme is empty), and after a career change creation is locked for good, so
    /// nothing left open then can ever be picked -- neither blocks buying.</summary>
    public static bool CreationChoicesOpen(CareerSummary startingCareer, CharacterFacts facts, bool freeAdvanceTaken, int careerCount) =>
        careerCount == 1
        && ((!freeAdvanceTaken && !startingCareer.IsCreature)
            || startingCareer.SkillGroups.Any(g => !Groups.Satisfied(g, facts.Skills))
            || startingCareer.TalentGroups.Any(g => !Groups.Satisfied(g, facts.Talents)));

    public static int Needed(SkillGroup group) => Math.Max(1, group.Options.Max(o => o.WildcardCount));

    /// <summary>How much of a group the character already holds, capped at what it needs.</summary>
    internal static int Held(SkillGroup group, IReadOnlyList<KnownSkill> skills) =>
        Groups.Satisfied(group, skills)
            ? Needed(group)
            : Math.Min(Needed(group), group.Options.Where(o => o.WildcardCount > 0).Sum(o => skills.Count(s => s.Skill.Slug == o.Slug)));
}

/// <summary>The creation lock (decided 4-6, goal 11): creation steps stay editable while the character
/// has one career and no logged purchase. Xp spent beyond the log (a pre-v4 paid purchase) is permanent.</summary>
public static class CreationLock
{
    public static bool IsLocked(int careerCount, int loggedPurchaseCount, int xpSpent, int loggedXp) =>
        careerCount > 1 || loggedPurchaseCount > 0 || xpSpent > loggedXp;

    /// <summary>Why creation is locked, naming the way back when there is one (suggestion 10); null when unlocked.</summary>
    public static string? Note(int careerCount, int loggedPurchaseCount, int xpSpent, int loggedXp, string careerName) =>
        careerCount > 1 ? "Creation steps are locked for good after a career change."
        : loggedPurchaseCount > 0 ? $"Creation steps are locked while purchases exist. Reset {careerName} to unlock."
        : xpSpent > loggedXp ? "Creation steps are locked: XP was spent before purchases were logged."
        : null;
}

public static partial class AdvancementEngine
{
    /// <summary>
    /// Finish career (decided 3, goal 5): every open characteristic step up to its ceiling, then every
    /// unsatisfied skill and talent group, each judged by <see cref="Advance"/> against the state the
    /// earlier ones leave. All or nothing: a missing pick, any refusal, or too little xp for the
    /// whole lot refuses and buys nothing. Never buys mastery.
    /// </summary>
    public static Result<IReadOnlyList<(AdvancePurchase Purchase, AdvanceOutcome Outcome)>> Finish(
        AdvancementState state, IReadOnlyDictionary<string, IReadOnlyList<Pick>> picks)
    {
        var bought = new List<(AdvancePurchase Purchase, AdvanceOutcome Outcome)>();
        if (state.CurrentCareer.IsCreature)
        {
            return Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>>.Success(bought);
        }

        var current = state with { Xp = new XpState(int.MaxValue / 2, 0) };
        RuleRefusal? Buy(AdvancePurchase purchase)
        {
            var outcome = Advance(current, purchase);
            if (!outcome.IsSuccess)
            {
                return outcome.Refusal;
            }

            bought.Add((purchase, outcome.Value));
            current = After(current, purchase, outcome.Value);
            return null;
        }

        foreach (var key in state.CurrentCareer.Scheme.Ceilings.Keys.Order())
        {
            while (current.AdvanceFor(key) + AdvanceKeys.StepFor(key) <= current.CurrentCareer.Scheme.CeilingFor(key))
            {
                if (Buy(new AdvancePurchase.CharacteristicAdvance(key)) is { } refusal)
                {
                    return Refused(refusal);
                }
            }
        }

        foreach (var group in state.CurrentCareer.SkillGroups)
        {
            var missing = Progress.Needed(group) - Progress.Held(group, current.Character.Skills);
            if (missing <= 0)
            {
                continue;
            }

            var chosen = group.Options is [{ WildcardCount: 0 } only] ? [new Pick(only.Slug, only.Spec)] : picks.GetValueOrDefault($"skill:{group.GroupIndex}") ?? [];
            if (chosen.Count < missing)
            {
                return PickMissing($"skill:{group.GroupIndex}");
            }

            foreach (var pick in chosen.Take(missing))
            {
                if (!group.Options.Any(o => Groups.Matches(o, new SkillRef(pick.Slug, pick.Spec))))
                {
                    return PickInvalid($"skill:{group.GroupIndex}");
                }

                if (Buy(new AdvancePurchase.SkillPurchase(new SkillRef(pick.Slug, pick.Spec))) is { } refusal)
                {
                    return Refused(refusal);
                }
            }
        }

        // Judged against `current` (lazily, per group): a talent an earlier group bought satisfies a later one offering it.
        foreach (var group in state.CurrentCareer.TalentGroups.Where(g => !Groups.Satisfied(g, current.Character.Talents)))
        {
            var chosen = group.Options is [var only] ? only : picks.GetValueOrDefault($"talent:{group.GroupIndex}")?.FirstOrDefault()?.Slug;
            if (chosen is null)
            {
                return PickMissing($"talent:{group.GroupIndex}");
            }

            if (!group.Options.Contains(chosen))
            {
                return PickInvalid($"talent:{group.GroupIndex}");
            }

            if (Buy(new AdvancePurchase.TalentPurchase(chosen)) is { } refusal)
            {
                return Refused(refusal);
            }
        }

        var total = bought.Sum(b => b.Outcome.XpCost);
        if (!state.Character.IsNpc && total > state.Xp.Available)
        {
            return Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>>.Refuse("insufficient-xp",
                $"Finishing costs {total} XP, but only {state.Xp.Available} XP is available -- {total - state.Xp.Available} more needed.", "xp");
        }

        return Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>>.Success(bought);
    }

    private static Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>> Refused(RuleRefusal refusal) =>
        Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>>.Refuse(refusal.Code, refusal.Message, refusal.Field);

    private static Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>> PickInvalid(string groupKey) =>
        Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>>.Refuse("finish-pick-invalid",
            "That choice is not one of this group's options.", groupKey);

    private static Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>> PickMissing(string groupKey) =>
        Result<IReadOnlyList<(AdvancePurchase, AdvanceOutcome)>>.Refuse("finish-pick-missing",
            "Choose an option for every group with alternatives before finishing the career.", groupKey);

    /// <summary>Only purchases logged in the current career can be undone (decided 5, 6).</summary>
    public static Result<LoggedPurchase> Undo(AdvancementState state, int index)
    {
        if (index < 0 || index >= state.CurrentPurchases.Count)
        {
            return Result<LoggedPurchase>.Refuse("purchase-not-found", "Only purchases made in the current career can be undone.", "index");
        }

        // An Arcane Lore skill can be learned and mastered in one career (decided 20): its mastery goes first.
        var purchase = state.CurrentPurchases[index];
        var skill = new SkillRef(purchase.Target, purchase.Spec);
        return purchase.Kind is PurchaseKind.Skill or PurchaseKind.SpecialTrainingSkill
            && state.CurrentPurchases.Skip(index + 1).Any(p => p.Kind == PurchaseKind.Mastery && new SkillRef(p.Target, p.Spec).Equals(skill))
            ? Result<LoggedPurchase>.Refuse("undo-mastery-first", $"Undo the mastery of {skill} bought after it first.", "index")
            : Result<LoggedPurchase>.Success(purchase);
    }

    /// <summary>The state a successful purchase leaves: advances, skills, talents, the log and xp spent.</summary>
    public static AdvancementState After(AdvancementState state, AdvancePurchase purchase, AdvanceOutcome outcome)
    {
        var advances = new Dictionary<AdvanceKey, int>(state.Advances);
        var skills = state.Character.Skills.ToList();
        var talents = new HashSet<string>(state.Character.Talents, StringComparer.Ordinal);

        switch (purchase)
        {
            case AdvancePurchase.CharacteristicAdvance c:
                advances[c.Key] = outcome.UpdatedAdvanceTotal!.Value;
                break;
            case AdvancePurchase.FreeAdvance f:
                advances[f.Key] = outcome.UpdatedAdvanceTotal!.Value;
                break;
            case AdvancePurchase.SkillPurchase s:
                skills.Add(new KnownSkill(s.Skill, 0));
                break;
            case AdvancePurchase.SpecialTraining { Kind: SpecialTrainingKind.Skill } st:
                skills.Add(new KnownSkill(new SkillRef(st.TargetSlug, st.Spec), 0));
                break;
            case AdvancePurchase.SkillMastery m:
                skills = [.. skills.Select(k => k.Skill.Equals(m.Skill) ? k with { Mastery = outcome.UpdatedMastery!.Value } : k)];
                break;
            case AdvancePurchase.TalentPurchase t:
                talents.Add(t.TalentSlug);
                break;
            case AdvancePurchase.SpecialTraining st:
                talents.Add(st.TargetSlug);
                break;
        }

        return state with
        {
            Advances = advances,
            Character = state.Character with { Skills = skills, Talents = talents },
            CurrentPurchases = outcome.Logged is { } logged ? [.. state.CurrentPurchases, logged] : state.CurrentPurchases,
            Xp = state.Xp with { Spent = state.Xp.Spent + outcome.XpCost },
        };
    }
}
