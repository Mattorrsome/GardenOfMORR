namespace WFRP.Rules.Advancement;

/// <summary>Which side of a Special Training purchase is being bought outside the current
/// career's normal offer (`rules-engine.md` §3).</summary>
public enum SpecialTrainingKind { Skill, Talent }

/// <summary>
/// The discriminated union of everything <see cref="Advancement.Advance"/> can be asked to
/// legalise (`rules-engine.md:5`). Each case carries only the already-resolved plain data its
/// own legality check needs -- no slug the engine would have to look up itself (AD-1, AD-11
/// stays entirely in <c>WFRP.Api</c>).
/// </summary>
public abstract record AdvancePurchase
{
    private AdvancePurchase()
    {
    }

    /// <summary>+5% to a Main Profile characteristic or +1 to a Secondary one. 100 xp
    /// (Table 3-1). Legal only while <c>current advance + step &lt;= currentCareer.Scheme[Key]</c>.</summary>
    public sealed record CharacteristicAdvance(AdvanceKey Key) : AdvancePurchase;

    /// <summary>A skill the current career offers, not already known. 100 xp.</summary>
    public sealed record SkillPurchase(string SkillSlug, bool AlreadyKnown) : AdvancePurchase;

    /// <summary>+10% mastery on an already-known skill. Capped at 20 globally per skill --
    /// never per career. 100 xp.</summary>
    public sealed record SkillMastery(string SkillSlug, int CurrentMastery) : AdvancePurchase;

    /// <summary>A talent the current career offers and the character does not already hold. 100 xp.</summary>
    public sealed record TalentPurchase(string TalentSlug, bool AlreadyHeld) : AdvancePurchase;

    /// <summary>Entering a new career. Three branches: an exit of the current career (100 xp),
    /// a Basic career that isn't (200 xp, flagged for GM approval), or an Advanced career that
    /// isn't (refused outright -- never falls through to the 200 xp branch). Trappings absence
    /// is flagged, never blocking.</summary>
    public sealed record CareerEntry(CareerSummary Target, bool TrappingsHeld) : AdvancePurchase;

    /// <summary>A skill or talent the current career does NOT offer -- the one legal route
    /// outside the scheme. 200 xp, flagged, never gated by career -- but a talent already held
    /// cannot be bought again (<paramref name="AlreadyHeld"/>, talents only).</summary>
    public sealed record SpecialTraining(SpecialTrainingKind Kind, string TargetSlug, bool AlreadyHeld = false) : AdvancePurchase;

    /// <summary>The one Free Advance granted at character generation (story 16,
    /// `rules-engine.md:78,96`): the same scheme-ceiling check as
    /// <see cref="CharacteristicAdvance"/>, but charges zero xp -- it still consumes scheme
    /// headroom exactly like a purchased advance. <paramref name="AlreadyUsed"/> mirrors
    /// <see cref="SkillPurchase.AlreadyKnown"/>'s "already done" shape -- exactly one grant
    /// per character, ever.</summary>
    public sealed record FreeAdvance(AdvanceKey Key, bool AlreadyUsed) : AdvancePurchase;
}
