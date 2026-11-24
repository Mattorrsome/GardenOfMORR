namespace WFRP.Rules.Advancement;

/// <summary>Experience points, as the two counters story 14 stores: everything ever awarded
/// and everything ever spent. Available xp is the difference, computed, never persisted.</summary>
public sealed record XpState(int Total, int Spent)
{
    public int Available => Total - Spent;
}

/// <summary>
/// The plain, already-resolved advancement state <see cref="AdvancementEngine.Advance"/> judges a
/// purchase against: the running total advance per characteristic (schemes never stack), the
/// current career's summary, the xp counters, the character's held skills and talents, and the
/// purchases already logged in the current career. Never an EF entity, never a document --
/// <c>WFRP.Api</c> builds this from a <c>CharacterDocument</c> plus rules rows (AD-1).
/// </summary>
public sealed record AdvancementState(
    IReadOnlyDictionary<AdvanceKey, int> Advances,
    CareerSummary CurrentCareer,
    XpState Xp,
    CharacterFacts Character,
    IReadOnlyList<LoggedPurchase> CurrentPurchases,
    bool IsStartingCareer)
{
    public int AdvanceFor(AdvanceKey key) => Advances.GetValueOrDefault(key);

    /// <summary>A character at generation, before anything is held: all a Free Advance check needs.</summary>
    public static AdvancementState AtCreation(string careerSlug, CareerTier tier, CareerScheme scheme) => new(
        new Dictionary<AdvanceKey, int>(),
        new CareerSummary(careerSlug, careerSlug, tier, new HashSet<string>(), scheme, [], [], null, false, false, false),
        new XpState(0, 0),
        new CharacterFacts("", false, false, false, [], new HashSet<string>(), new HashSet<SkillRef>()),
        [], IsStartingCareer: true);
}

/// <summary>
/// The advancement engine (`rules-engine.md` §3, CAP-9). A single dispatcher matching
/// `rules-engine.md:5`'s <c>Advance(character, purchase) → Result&lt;Character&gt;</c> shape,
/// pattern-matching on <see cref="AdvancePurchase"/> to one internal legality check per kind.
/// Pure: no IO, no ambient state, no thrown exceptions for a game-legal refusal (AD-3).
///
/// Named <c>AdvancementEngine</c>, not <c>Advancement</c>, so callers never have to disambiguate
/// the type from the <c>WFRP.Rules.Advancement</c> namespace it lives in.
/// </summary>
public static partial class AdvancementEngine
{
    private const int CharacteristicAdvanceCost = 100;
    private const int SkillPurchaseCost = 100;
    private const int SkillMasteryCost = 100;
    private const int TalentPurchaseCost = 100;
    private const int CareerExitEntryCost = 100;
    private const int CareerNonExitEntryCost = 200;
    private const int SpecialTrainingCost = 200;

    private const int MasteryStep = 10;
    private const int MasteryCap = 20;

    public static Result<AdvanceOutcome> Advance(AdvancementState character, AdvancePurchase purchase) =>
        purchase switch
        {
            AdvancePurchase.CharacteristicAdvance p => AdvanceCharacteristic(character, p),
            AdvancePurchase.SkillPurchase p => PurchaseSkill(character, p),
            AdvancePurchase.SkillMastery p => PurchaseMastery(character, p),
            AdvancePurchase.TalentPurchase p => PurchaseTalent(character, p),
            AdvancePurchase.CareerEntry p => EnterCareer(character, p),
            AdvancePurchase.SpecialTraining p => PurchaseSpecialTraining(character, p),
            AdvancePurchase.FreeAdvance p => GrantFreeAdvance(character, p),
            _ => throw new ArgumentOutOfRangeException(nameof(purchase), purchase, "Unknown AdvancePurchase kind."),
        };

    private static Result<AdvanceOutcome> AdvanceCharacteristic(
        AdvancementState character, AdvancePurchase.CharacteristicAdvance purchase)
    {
        var step = AdvanceKeys.StepFor(purchase.Key);
        var current = character.AdvanceFor(purchase.Key);
        var ceiling = character.CurrentCareer.Scheme.CeilingFor(purchase.Key);

        if (current + step > ceiling)
        {
            return Result<AdvanceOutcome>.Refuse("advance-exceeds-scheme",
                $"{character.CurrentCareer.Slug}'s advance scheme allows {AdvanceKeys.Format(purchase.Key, ceiling)} " +
                $"above your Starting Profile, and you have already taken {AdvanceKeys.Format(purchase.Key, current)}.",
                $"advances.{purchase.Key}");
        }

        return ChargeLogged(character, CharacteristicAdvanceCost, PurchaseKind.Characteristic, purchase.Key.ToString(), null,
            new AdvanceOutcome(CharacteristicAdvanceCost, UpdatedAdvanceTotal: current + step));
    }

    private static Result<AdvanceOutcome> PurchaseSkill(AdvancementState character, AdvancePurchase.SkillPurchase purchase)
    {
        var skill = purchase.Skill;
        var career = character.CurrentCareer;
        var facts = character.Character;

        if (string.IsNullOrWhiteSpace(skill.Spec)
            && career.SkillGroups.Any(g => g.Options.Any(o => o.WildcardCount > 0 && o.Slug == skill.Slug))
            && !career.SkillGroups.Any(g => g.Options.Contains(skill)))
        {
            return Result<AdvanceOutcome>.Refuse("missing_spec",
                $"{career.Name} offers {skill.Slug} with a specialisation of your choice -- name it.", "spec");
        }

        if (facts.Known(skill) is not null)
        {
            return Result<AdvanceOutcome>.Refuse("skill-already-known", $"{skill} is already known.", "skillSlug");
        }

        var matching = career.SkillGroups.Where(g => g.Options.Any(o => Groups.Matches(o, skill))).ToList();
        if (!facts.ArcaneLoreSkills.Contains(skill) && !matching.Any(g => !Groups.Satisfied(g, facts.Skills)))
        {
            if (matching.Count > 0)
            {
                var held = facts.Skills.First(s => matching[0].Options.Any(o => o.WildcardCount > 0 ? o.Slug == s.Skill.Slug : o.Equals(s.Skill)));
                return Result<AdvanceOutcome>.Refuse("skill-group-taken",
                    $"{career.Name} offers {skill} only instead of {held.Skill}, which you already have -- buy it as Special Training instead.",
                    "skillSlug");
            }

            return Result<AdvanceOutcome>.Refuse("skill-not-offered",
                $"{career.Name} does not offer {skill} -- buy it as Special Training instead.", "skillSlug");
        }

        return ChargeLogged(character, SkillPurchaseCost, PurchaseKind.Skill, skill.Slug, skill.Spec, new AdvanceOutcome(SkillPurchaseCost));
    }

    private static Result<AdvanceOutcome> PurchaseMastery(AdvancementState character, AdvancePurchase.SkillMastery purchase)
    {
        var skill = purchase.Skill;
        if (character.Character.Known(skill) is not { } known)
        {
            return Result<AdvanceOutcome>.Refuse("skill-not-known", $"{skill} is not a skill this character already knows.", "skillSlug");
        }

        var updated = known.Mastery + MasteryStep;
        if (updated > MasteryCap)
        {
            return Result<AdvanceOutcome>.Refuse("mastery-cap",
                $"{skill} mastery is capped at {MasteryCap}%, and it is already at {known.Mastery}%.", "mastery");
        }

        // Arcane Lore exception (decided 20): its lore skill can be mastered at any time, as if offered.
        if (!character.Character.ArcaneLoreSkills.Contains(skill))
        {
            if (character.IsStartingCareer)
            {
                return MasteryNotOffered("The starting career offers no mastery -- creation granted its skills.");
            }

            if (!character.CurrentCareer.SkillGroups.Any(g => g.Options.Any(o => Groups.Matches(o, skill))))
            {
                return MasteryNotOffered($"{character.CurrentCareer.Name} does not offer {skill}, so it offers no mastery of it.");
            }

            if (character.CurrentPurchases.Any(p => p.Kind is PurchaseKind.Skill or PurchaseKind.SpecialTrainingSkill && Logs(p, skill)))
            {
                return MasteryNotOffered($"{skill} was learned in this career; mastery needs a later career that offers it.");
            }

            if (character.CurrentPurchases.Any(p => p.Kind == PurchaseKind.Mastery && Logs(p, skill)))
            {
                return Result<AdvanceOutcome>.Refuse("mastery-once-per-career",
                    $"{skill} mastery has already been raised in {character.CurrentCareer.Name} -- a career sells one step.", "skillSlug");
            }
        }

        return ChargeLogged(character, SkillMasteryCost, PurchaseKind.Mastery, skill.Slug, skill.Spec,
            new AdvanceOutcome(SkillMasteryCost, UpdatedMastery: updated));
    }

    private static bool Logs(LoggedPurchase purchase, SkillRef skill) => new SkillRef(purchase.Target, purchase.Spec).Equals(skill);

    private static Result<AdvanceOutcome> MasteryNotOffered(string message) =>
        Result<AdvanceOutcome>.Refuse("mastery-not-offered", message, "skillSlug");

    private static Result<AdvanceOutcome> PurchaseTalent(AdvancementState character, AdvancePurchase.TalentPurchase purchase)
    {
        var slug = purchase.TalentSlug;
        var talents = character.Character.Talents;
        if (talents.Contains(slug))
        {
            return TalentAlreadyHeld(slug);
        }

        var matching = character.CurrentCareer.TalentGroups.Where(g => g.Options.Contains(slug)).ToList();
        if (matching.Count == 0)
        {
            return Result<AdvanceOutcome>.Refuse("talent-not-offered",
                $"{character.CurrentCareer.Name} does not offer {slug} -- buy it as Special Training instead.", "talentSlug");
        }

        if (matching.All(g => Groups.Satisfied(g, talents)))
        {
            var held = matching[0].Options.First(talents.Contains);
            return Result<AdvanceOutcome>.Refuse("talent-group-taken",
                $"{character.CurrentCareer.Name} offers {slug} only instead of {held}, which you already have -- buy it as Special Training instead.",
                "talentSlug");
        }

        return ChargeLogged(character, TalentPurchaseCost, PurchaseKind.Talent, slug, null, new AdvanceOutcome(TalentPurchaseCost));
    }

    private static Result<AdvanceOutcome> TalentAlreadyHeld(string talentSlug) =>
        Result<AdvanceOutcome>.Refuse("talent-already-held", $"{talentSlug} is already held -- a talent cannot be taken twice.", "talentSlug");

    private static Result<AdvanceOutcome> EnterCareer(AdvancementState character, AdvancePurchase.CareerEntry purchase)
    {
        var target = purchase.Target;
        var facts = character.Character;

        if (target.Slug == character.CurrentCareer.Slug)
        {
            return Result<AdvanceOutcome>.Refuse("career-already-current", $"{target.Name} is already the current career.", "targetCareerSlug");
        }

        if (target.IsCreature)
        {
            if (!facts.IsNpc)
            {
                return Result<AdvanceOutcome>.Refuse("creature-career-not-for-pc",
                    $"{target.Name} is a creature career -- never open to a player character.", "targetCareerSlug");
            }

            return target.VampireOnly && !facts.IsVampire
                ? Result<AdvanceOutcome>.Refuse("career-vampire-only", $"Only a vampire may enter {target.Name}.", "targetCareerSlug")
                : Result<AdvanceOutcome>.Success(new AdvanceOutcome(0));
        }

        if (target.RaceRestriction is { } races && !races.Contains(facts.Race))
        {
            return Result<AdvanceOutcome>.Refuse("career-race-restricted",
                $"{target.Name} is open only to {string.Join(", ", races.Order(StringComparer.Ordinal).Select(RaceName))}.",
                "targetCareerSlug");
        }

        if (target.RequiresInsanity && !facts.HasInsanity)
        {
            return Result<AdvanceOutcome>.Refuse("career-needs-insanity", $"{target.Name} needs at least one insanity.", "targetCareerSlug");
        }

        if (character.CurrentCareer.ExitSlugs.Contains(target.Slug))
        {
            return ChargeXp(character, CareerExitEntryCost, new AdvanceOutcome(CareerExitEntryCost));
        }

        if (target.Tier == CareerTier.Basic)
        {
            return ChargeXp(character, CareerNonExitEntryCost, new AdvanceOutcome(CareerNonExitEntryCost, RequiresGmApproval: true));
        }

        // Advanced, not an exit -- refused outright. Never falls through to the 200xp branch:
        // advanced careers "must be earned through play by progressing from Basic Careers."
        return Result<AdvanceOutcome>.Refuse("advanced-career-not-exit",
            $"{target.Slug} is an Advanced career and is not an exit of {character.CurrentCareer.Slug} -- " +
            "Advanced careers must be earned through play by progressing from Basic Careers.",
            "targetCareerSlug");
    }

    /// <summary>"wood-elf" -> "Wood Elf": a race slug as refusal text names it.</summary>
    private static string RaceName(string slug) =>
        string.Join(' ', slug.Split('-').Select(w => w.Length == 0 ? w : char.ToUpperInvariant(w[0]) + w[1..]));

    private static Result<AdvanceOutcome> PurchaseSpecialTraining(AdvancementState character, AdvancePurchase.SpecialTraining purchase)
    {
        if (purchase.Kind == SpecialTrainingKind.Talent)
        {
            return character.Character.Talents.Contains(purchase.TargetSlug)
                ? TalentAlreadyHeld(purchase.TargetSlug)
                : ChargeLogged(character, SpecialTrainingCost, PurchaseKind.SpecialTrainingTalent, purchase.TargetSlug, null,
                    new AdvanceOutcome(SpecialTrainingCost, IsSpecialTraining: true));
        }

        var skill = new SkillRef(purchase.TargetSlug, purchase.Spec);
        return character.Character.Known(skill) is not null
            ? Result<AdvanceOutcome>.Refuse("skill-already-known", $"{skill} is already known.", "skillSlug")
            : ChargeLogged(character, SpecialTrainingCost, PurchaseKind.SpecialTrainingSkill, skill.Slug, skill.Spec,
                new AdvanceOutcome(SpecialTrainingCost, IsSpecialTraining: true));
    }

    private static Result<AdvanceOutcome> GrantFreeAdvance(AdvancementState character, AdvancePurchase.FreeAdvance purchase)
    {
        if (purchase.AlreadyUsed)
        {
            return Result<AdvanceOutcome>.Refuse("free-advance-exhausted",
                "The Free Advance granted at character generation has already been used, and may only be used once.",
                "freeAdvance");
        }

        var step = AdvanceKeys.StepFor(purchase.Key);
        var current = character.AdvanceFor(purchase.Key);
        var ceiling = character.CurrentCareer.Scheme.CeilingFor(purchase.Key);

        if (current + step > ceiling)
        {
            return Result<AdvanceOutcome>.Refuse("advance-exceeds-scheme",
                $"{character.CurrentCareer.Slug}'s advance scheme allows {AdvanceKeys.Format(purchase.Key, ceiling)} " +
                $"above your Starting Profile, and you have already taken {AdvanceKeys.Format(purchase.Key, current)}.",
                $"advances.{purchase.Key}");
        }

        // Zero-cost: the Free Advance still consumes scheme headroom, but never charges xp,
        // so it bypasses ChargeXp entirely rather than calling it with a cost of 0.
        return Result<AdvanceOutcome>.Success(new AdvanceOutcome(XpCost: 0, UpdatedAdvanceTotal: current + step));
    }

    /// <summary><see cref="ChargeXp"/>, then attaches the log entry with what was actually charged.</summary>
    private static Result<AdvanceOutcome> ChargeLogged(
        AdvancementState character, int cost, PurchaseKind kind, string target, string? spec, AdvanceOutcome outcome)
    {
        var charged = ChargeXp(character, cost, outcome);
        return charged.IsSuccess
            ? Result<AdvanceOutcome>.Success(charged.Value with { Logged = new LoggedPurchase(kind, target, spec, charged.Value.XpCost) })
            : charged;
    }

    /// <summary>NPCs are charged nothing (decided 11): their cost is 0 and never refused for xp.</summary>
    private static Result<AdvanceOutcome> ChargeXp(AdvancementState character, int cost, AdvanceOutcome outcome) =>
        character.Character.IsNpc
            ? Result<AdvanceOutcome>.Success(outcome with { XpCost = 0 })
            : cost > character.Xp.Available
                ? Result<AdvanceOutcome>.Refuse("insufficient-xp",
                    $"This purchase costs {cost} xp, but only {character.Xp.Available} xp is available.", "xp")
                : Result<AdvanceOutcome>.Success(outcome);
}
