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

    /// <summary>A skill an open group of the current career offers (or an Arcane Lore's lore skill), not already known. 100 xp.</summary>
    public sealed record SkillPurchase(SkillRef Skill) : AdvancePurchase;

    /// <summary>+10% mastery on a skill known before entering the current career, which offers it.
    /// One step per career; capped at 20 globally per skill. 100 xp.</summary>
    public sealed record SkillMastery(SkillRef Skill) : AdvancePurchase;

    /// <summary>A talent the current career offers and the character does not already hold. 100 xp.</summary>
    public sealed record TalentPurchase(string TalentSlug) : AdvancePurchase;

    /// <summary>Entering a new career. Three branches: an exit of the current career (100 xp),
    /// a Basic career that isn't (200 xp, flagged for GM approval), or an Advanced career that
    /// isn't (refused outright -- never falls through to the 200 xp branch). Race and insanity
    /// limits refuse first; a creature career is an NPC's only, free, with no exit or tier rule.</summary>
    public sealed record CareerEntry(CareerSummary Target) : AdvancePurchase;

    /// <summary>A skill or talent the current career does NOT offer -- the one legal route
    /// outside the scheme. 200 xp, flagged, never gated by career -- but never something the
    /// character already has (<paramref name="Spec"/>: a skill's specialisation).</summary>
    public sealed record SpecialTraining(SpecialTrainingKind Kind, string TargetSlug, string? Spec = null) : AdvancePurchase;

    /// <summary>The one Free Advance granted at character generation (story 16,
    /// `rules-engine.md:78,96`): the same scheme-ceiling check as
    /// <see cref="CharacteristicAdvance"/>, but charges zero xp -- it still consumes scheme
    /// headroom exactly like a purchased advance. <paramref name="AlreadyUsed"/> mirrors
    /// <see cref="SkillPurchase.AlreadyKnown"/>'s "already done" shape -- exactly one grant
    /// per character, ever.</summary>
    public sealed record FreeAdvance(AdvanceKey Key, bool AlreadyUsed) : AdvancePurchase;
}
