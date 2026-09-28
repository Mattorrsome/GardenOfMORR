using WFRP.Rules.Tests;

namespace WFRP.Rules.Insanity;

/// <summary>
/// Which breaking-point path a 6+ Insanity Point gain offers (Chapter IX). The ordinary Will
/// Power Test is always eligible; the-glorious-corruption and host-of-fiends are eligible only
/// pre-first-disorder (their own book text) and each need their own fictional trigger -- contact
/// with Chaos energy, a nearby Daemon slain -- that this engine has no way to see. A human picks
/// whichever the scene supports; offering every eligible path and deciding nothing is the point.
/// </summary>
public enum BreakingPointPath
{
    Ordinary,
    GloriousCorruptionBypass,
    HostOfFiendsBypass,
}

/// <summary>
/// One eligible breaking-point path and what a failed test costs. <c>DisorderSlug</c> is null for
/// <see cref="BreakingPointPath.Ordinary"/> -- the book lets the GM pick any disorder from its
/// table there, never a fixed one -- and is the fixed slug the bypass path's own failure grants.
/// </summary>
public sealed record BreakingPointOffer(BreakingPointPath Path, string? DisorderSlug);

/// <summary>
/// A resolved breaking-point Will Power Test for one chosen path: the underlying test, and --
/// only on a failure -- what it costs. <c>DisorderSlugOnFailure</c> is the bypass path's own fixed
/// slug (null for <see cref="BreakingPointPath.Ordinary"/>, whose failure lets the GM pick any
/// disorder from the book's table); <c>SuicideFixationOnFailure</c> is Heart of Despair's override
/// of the ordinary outcome, true only when that disorder is held AND the chosen path is Ordinary
/// AND the test failed.
/// </summary>
public sealed record BreakingPointResolution(TestResult Test, string? DisorderSlugOnFailure, bool SuicideFixationOnFailure);

/// <summary>
/// Chapter IX's Insanity Point ratchet and breaking-point evaluator. Pure and offer-only: nothing
/// here mutates a character or remembers a prior offer (this story's own "Never persist a
/// pending/unresolved offer") -- every method just answers "is X eligible" against the
/// caller-supplied current state, recomputed fresh on every call.
/// </summary>
public static class InsanityPoints
{
    public const int BreakingPointThreshold = 6;

    private const string GloriousCorruptionSlug = "the-glorious-corruption";
    private const string HeartOfDespairSlug = "heart-of-despair";
    private const string HostOfFiendsSlug = "host-of-fiends";

    /// <summary>
    /// A breaking-point Will Power Test is offered only when a GAIN (never a loss -- IP is
    /// non-monotonic; Surgery/Drugs/the Shallyan cures all move it down) lands the running total
    /// at 6+. This re-arms on every such gain, including one from a character already parked at 6+
    /// (Design Notes worked example: IP=12 fails to 6 and STOPS; the next gain to 7 arms the next
    /// offer) -- a pure per-event check, never an "already offered" flag, because nothing here
    /// remembers a prior offer at all.
    /// </summary>
    public static bool IsBreakingPointOffered(int insanityPointsBeforeGain, int gainAmount) =>
        gainAmount > 0 && insanityPointsBeforeGain + gainAmount >= BreakingPointThreshold;

    /// <summary>Whether the character has gained at least one disorder yet -- the gate every
    /// pre-first-disorder override (glorious corruption, host of fiends) checks.</summary>
    public static bool HasDisorder(IReadOnlyCollection<string> heldInsanitySlugs) => heldInsanitySlugs.Count > 0;

    /// <summary>
    /// Every breaking-point path eligible for the offer, given the disorders already held. Once
    /// any disorder is held, only the ordinary test remains eligible -- the two bypass paths are
    /// pre-first-disorder only, per the acceptance criterion covering a character who already
    /// holds <c>the-glorious-corruption</c>.
    /// </summary>
    public static IReadOnlyList<BreakingPointOffer> EligibleBreakingPointPaths(IReadOnlyCollection<string> heldInsanitySlugs)
    {
        var offers = new List<BreakingPointOffer> { new(BreakingPointPath.Ordinary, null) };

        if (!HasDisorder(heldInsanitySlugs))
        {
            offers.Add(new BreakingPointOffer(BreakingPointPath.GloriousCorruptionBypass, GloriousCorruptionSlug));
            offers.Add(new BreakingPointOffer(BreakingPointPath.HostOfFiendsBypass, HostOfFiendsSlug));
        }

        return offers;
    }

    /// <summary>
    /// Heart of Despair (`insanity.seed.json`), once held, replaces the ordinary breaking-point
    /// outcome: a failed test fixates the character on suicide instead of granting a new disorder
    /// (its own book text: "rather than gaining a new disorder"). Checked by slug -- this story's
    /// "Never read per-disorder mechanic flags from seed data" -- never read from the Insanity row
    /// itself, which carries only Slug/Name/Description.
    /// </summary>
    public static bool OverridesWithSuicideFixation(IReadOnlyCollection<string> heldInsanitySlugs) =>
        heldInsanitySlugs.Contains(HeartOfDespairSlug);

    /// <summary>
    /// Resolves a chosen breaking-point path's Will Power Test and what its failure costs, in one
    /// pure call -- the test roll (reusing <see cref="SkillTest.Test"/> directly, no new WP-test
    /// primitive per this story's own Code Map), the ordinary path's Heart of Despair override, and
    /// a bypass path's own fixed disorder slug, all resolved here so the API layer only shapes the
    /// response (AD-13: "the API projects and enriches; it never calculates"). The caller is
    /// responsible for confirming <paramref name="path"/> is actually eligible first (see
    /// <see cref="EligibleBreakingPointPaths"/>) -- this trusts it and resolves whichever path it's
    /// given.
    /// </summary>
    public static Result<BreakingPointResolution> ResolveBreakingPointTest(
        int? willPower, BreakingPointPath path, IReadOnlyCollection<string> heldInsanitySlugs, int modifier, int roll)
    {
        var test = SkillTest.Test(willPower, SkillType.Basic, isTrained: true, modifier, roll);
        if (!test.IsSuccess)
        {
            return Result<BreakingPointResolution>.Refuse(test.Refusal!);
        }

        if (test.Value.Success)
        {
            return Result<BreakingPointResolution>.Success(new BreakingPointResolution(test.Value, null, false));
        }

        if (path == BreakingPointPath.Ordinary)
        {
            return Result<BreakingPointResolution>.Success(
                new BreakingPointResolution(test.Value, null, OverridesWithSuicideFixation(heldInsanitySlugs)));
        }

        var disorderSlug = EligibleBreakingPointPaths(heldInsanitySlugs).FirstOrDefault(o => o.Path == path)?.DisorderSlug;
        return Result<BreakingPointResolution>.Success(new BreakingPointResolution(test.Value, disorderSlug, false));
    }
}
