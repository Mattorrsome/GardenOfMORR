using System.Text.Json;
using WFRP.Rules.Combat;
using WFRP.Rules.Dice;
using WFRP.Rules.Generation;
using WFRP.Rules.Simulation;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Story 26: the pure pieces behind <c>/api/roll/*</c> -- the working-returning Ulric's
/// Fury chain, the single-attack resolver extracted from <c>DuelSimulator</c>, Sudden Death,
/// critical-table location mapping, armour at a location, and GM-supplied dice.</summary>
public class AttackResolutionTests
{
    private sealed class QueueDieSource(IEnumerable<int> rolls) : IDieSource
    {
        private readonly Queue<int> _rolls = new(rolls);

        public int Roll(int sides) => _rolls.Count > 0
            ? _rolls.Dequeue()
            : throw new InvalidOperationException("QueueDieSource exhausted.");
    }

    private static readonly IReadOnlyList<HitLocationBand> Biped =
    [
        new(1, 15, 0, "Head"), new(16, 35, 0, "Right Arm"), new(36, 55, 0, "Left Arm"),
        new(56, 80, 0, "Body"), new(81, 90, 0, "Right Leg"), new(91, 100, 0, "Left Leg"),
    ];

    private static int[] Ints(JsonElement e) => [.. e.EnumerateArray().Select(x => x.GetInt32())];

    // ---- Ulric's Fury working -------------------------------------------------------------

    [Fact]
    public void RollUlricsFury_ArnalfsWorkedExample_ShowsEveryDieAndConfirm()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("ulricsFury")[0];
        var dice = new QueueDieSource(Ints(fixture.GetProperty("dieQueue")));

        var working = AttackDamage.RollUlricsFury(
            fixture.GetProperty("flatDamage").GetInt32(), fixture.GetProperty("toHitTargetPercent").GetInt32(), dice);

        Assert.Equal(fixture.GetProperty("expectedTotal").GetInt32(), working.Total);
        Assert.Equal(Ints(fixture.GetProperty("expectedDamageDice")), working.DamageDice);
        Assert.Equal(Ints(fixture.GetProperty("expectedConfirmRolls")), working.Confirms.Select(c => c.Roll));
        Assert.All(working.Confirms, c => Assert.True(c.Passed));
    }

    [Fact]
    public void RollUlricsFury_ConfirmFails_ChainStopsAtTheFirstDie_AndTheFailedConfirmIsShown()
    {
        var working = AttackDamage.RollUlricsFury(flatDamage: 4, toHitTargetPercent: 50, new QueueDieSource([10, 99]));

        Assert.Equal([10], working.DamageDice);
        Assert.Equal([new UlricsFuryConfirm(99, false)], working.Confirms);
        Assert.Equal(14, working.Total);
    }

    // ---- Attack resolution ----------------------------------------------------------------

    [Fact]
    public void Resolve_ArielsWorkedExample_ReproducesThePrintedNumbers()
    {
        var f = FixtureFile.DerivedValues().GetProperty("attackResolution")[0];
        var bands = f.GetProperty("locations").EnumerateArray()
            .Select(b => new HitLocationBand(
                b.GetProperty("rollMin").GetInt32(), b.GetProperty("rollMax").GetInt32(),
                b.GetProperty("armourPoints").GetInt32(), b.GetProperty("location").GetString()))
            .ToList();

        var result = AttackResolution.Resolve(
            f.GetProperty("toHitCharacteristic").GetInt32(), f.GetProperty("modifier").GetInt32(),
            f.GetProperty("attackRoll").GetInt32(), bands, f.GetProperty("damageFormula").GetString(),
            f.GetProperty("strengthBonus").GetInt32(), f.GetProperty("targetToughnessBonus").GetInt32(),
            targetHelpless: false, woundsRemaining: null, new QueueDieSource(Ints(f.GetProperty("dieQueue"))));

        var working = result.Value;
        Assert.True(working.Hit);
        var hit = working.HitResult!;
        Assert.Equal(f.GetProperty("expectedLocationRoll").GetInt32(), hit.LocationRoll);
        Assert.Equal(f.GetProperty("expectedLocation").GetString(), hit.Location);
        Assert.Equal(f.GetProperty("expectedDamageBeforeReduction").GetInt32(), hit.DamageBeforeReduction);
        Assert.Equal(f.GetProperty("expectedArmourPoints").GetInt32(), hit.ArmourPoints);
        Assert.Equal(f.GetProperty("expectedDamageAfterReduction").GetInt32(), hit.DamageAfterReduction);
        Assert.False(hit.IsCritical);
    }

    [Fact]
    public void Resolve_ArnalfsWorkedExample_FuryChainTotals32()
    {
        // WS 50: attack roll 30 hits; then the fixture's d10/d100 queue.
        var fury = FixtureFile.DerivedValues().GetProperty("ulricsFury")[0];
        var dice = new QueueDieSource(Ints(fury.GetProperty("dieQueue")));

        var hit = AttackResolution.Resolve(50, 0, 30, Biped, "SB", 4, null, false, null, dice).Value.HitResult!;

        Assert.Equal(32, hit.DamageBeforeReduction);
        Assert.Equal([10, 10, 8], hit.Fury.DamageDice);
        Assert.Null(hit.DamageAfterReduction); // no target: stops before reduction
    }

    [Fact]
    public void Resolve_Miss_HasNoHitWorking_AndConsumesNoDamageDice()
    {
        var working = AttackResolution.Resolve(30, 0, 77, Biped, "SB", 4, 3, false, 10, new QueueDieSource([])).Value;

        Assert.False(working.Hit);
        Assert.Null(working.HitResult);
        Assert.Equal(77, working.Test.Roll);
        Assert.Equal(30, working.Test.Target);
    }

    [Fact]
    public void Resolve_HelplessTarget_AutoHits_LocationFromTheRoll_AndTheBonusDieIsSeparate()
    {
        var working = AttackResolution.Resolve(30, 0, 99, Biped, "SB", 4, 3, targetHelpless: true, 0, new QueueDieSource([5, 7])).Value;

        Assert.True(working.Hit);
        var hit = working.HitResult!;
        Assert.Equal(99, hit.LocationRoll);
        Assert.Equal(7, hit.HelplessBonusDie);
        Assert.Equal(4 + 5 + 7, hit.DamageBeforeReduction);
    }

    [Fact]
    public void Resolve_Unarmed_DamageIsSbMinus4_AndArmourCountsDouble()
    {
        IReadOnlyList<HitLocationBand> armoured = [new(1, 100, 2, "Body")];
        var hit = AttackResolution.Resolve(60, 0, 11, armoured, null, 4, 1, false, null, new QueueDieSource([9])).Value.HitResult!;

        Assert.True(hit.IsUnarmed);
        Assert.Equal(0, hit.FlatDamage);
        Assert.Equal(2, hit.ArmourPoints);
        Assert.Equal(4, hit.EffectiveArmourPoints);
        Assert.Equal(9 - 1 - 4, hit.DamageAfterReduction);
    }

    [Theory]
    [InlineData(5, 8, true, 3)]
    [InlineData(9, 9, false, null)]
    [InlineData(9, 10, true, 1)]
    public void Resolve_CriticalTrigger_StrictlyExceedsRemainingWounds(int remaining, int after, bool critical, int? cv)
    {
        // flat "1" + d10 (after - 1, never a Fury 10) vs TB 0, no armour.
        var hit = AttackResolution.Resolve(60, 0, 11, Biped, "1", 0, 0, false, remaining, new QueueDieSource([after - 1])).Value.HitResult!;

        Assert.Equal(after, hit.DamageAfterReduction);
        Assert.Equal(critical, hit.IsCritical);
        Assert.Equal(cv, hit.CriticalValue);
    }

    [Fact]
    public void Resolve_NullToHitCharacteristic_Refuses()
    {
        var result = AttackResolution.Resolve(null, 0, 11, Biped, "3", 0, null, false, null, new QueueDieSource([]));

        Assert.False(result.IsSuccess);
        Assert.Equal("absent-characteristic", result.Refusal!.Code);
    }

    [Theory]
    [InlineData("Melee", false)]
    [InlineData("Missile", true)]
    [InlineData(null, false)]
    public void UsesBallisticSkill_OnlyForMissileWeapons(string? weaponClass, bool expected) =>
        Assert.Equal(expected, AttackResolution.UsesBallisticSkill(weaponClass));

    // ---- Critical table, Sudden Death, location mapping --------------------------------------

    [Fact]
    public void SuddenDeath_WorkedExamplesFromTheFixture()
    {
        foreach (var c in FixtureFile.DerivedValues().GetProperty("criticalTableRoll").EnumerateArray())
        {
            Assert.Equal(
                c.GetProperty("expectedSuddenDeath").GetBoolean(),
                CriticalHits.SuddenDeath(c.GetProperty("criticalValue").GetInt32(), c.GetProperty("expectedEffect").GetInt32()));
        }
    }

    [Theory]
    [InlineData(4, 5, false)]
    [InlineData(4, 6, true)]
    [InlineData(5, 1, true)]
    [InlineData(10, 1, true)]
    public void SuddenDeath_EffectSixPlusOrCriticalValueFivePlusSlays(int cv, int effect, bool dead) =>
        Assert.Equal(dead, CriticalHits.SuddenDeath(cv, effect));

    [Fact]
    public void CriticalEffectNumber_ResolvesTheColumnSlice()
    {
        IReadOnlyList<RandomTableEntry> plusSeven = [new(1, 80, "8"), new(81, 90, "7"), new(91, 100, "7")];

        Assert.Equal(7, CriticalHits.CriticalEffectNumber(7, plusSeven, 85).Value);
        Assert.Equal("+7", CriticalHits.Table63Column(7));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(11)]
    public void CriticalEffectNumber_CriticalValueOutOfRange_Refuses(int cv)
    {
        var result = CriticalHits.CriticalEffectNumber(cv, [], 50);

        Assert.Equal("invalid_critical_value", result.Refusal!.Code);
    }

    [Theory]
    [InlineData("Head", "Head")]
    [InlineData("Right Arm", "Arm")]
    [InlineData("Left Leg", "Leg")]
    [InlineData("Left Rear Leg", "Leg")]
    [InlineData("Right Front Leg", "Leg")]
    [InlineData("Right Wing", "Wing")]
    [InlineData("Body", "Body")]
    [InlineData("Arm", "Arm")]
    [InlineData("Tentacle", null)]
    public void CriticalLocation_MapsHitLocationTextToItsCriticalTable(string location, string? expected) =>
        Assert.Equal(expected, CriticalHits.CriticalLocation(location));

    // ---- Armour at location ----------------------------------------------------------------

    [Fact]
    public void ArmourAt_SumsPiecesCoveringTheLocation_WingReadsArms()
    {
        LocationArmour[] pieces =
        [
            LocationArmour.FromCoverage(["Body", "Arms"], 1), // leather jack
            LocationArmour.FromCoverage(["Head"], 2),
            new(0, 1, 1, 0),
        ];

        Assert.Equal(2, HitLocation.ArmourAt("Head", pieces));
        Assert.Equal(2, HitLocation.ArmourAt("Left Arm", pieces));
        Assert.Equal(2, HitLocation.ArmourAt("Right Wing", pieces));
        Assert.Equal(2, HitLocation.ArmourAt("Body", pieces));
        Assert.Equal(0, HitLocation.ArmourAt("Left Rear Leg", pieces));
        Assert.Equal(0, HitLocation.ArmourAt("Tentacle", pieces));
    }

    // ---- GM-supplied dice ------------------------------------------------------------------

    [Fact]
    public void PresetDieSource_UsesSuppliedDicePerSides_ThenFallsBack()
    {
        var dice = new PresetDieSource(new QueueDieSource([3, 44]), new Dictionary<int, IReadOnlyList<int>>
        {
            [10] = [10, 8],
            [100] = [20],
        });

        Assert.Equal(10, dice.Roll(10));
        Assert.Equal(20, dice.Roll(100));
        Assert.Equal(8, dice.Roll(10));
        Assert.Equal(3, dice.Roll(10));
        Assert.Equal(44, dice.Roll(100));
    }

    [Fact]
    public void PresetDieSource_AnySidesQueue_FeedsWhicheverDieIsRolled()
    {
        var dice = new PresetDieSource(new QueueDieSource([]), any: [4, 6]);

        var roll = DieExpression.Evaluate("2d10+30", dice);

        Assert.Equal([4, 6], roll.Dice);
        Assert.Equal(40, roll.Total);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(11)]
    public void PresetDieSource_ValueOutsideTheDie_Throws(int value)
    {
        var dice = new PresetDieSource(new QueueDieSource([]), new Dictionary<int, IReadOnlyList<int>> { [10] = [value] });

        Assert.Throws<PresetDieOutOfRangeException>(() => dice.Roll(10));
    }

    [Fact]
    public void TryResolve_ReturnsNullOffTheTable()
    {
        IReadOnlyList<RandomTableEntry> entries = [new(1, 50, "a"), new(51, 100, "b")];

        Assert.Equal("b", RandomTableRoll.TryResolve(entries, 51));
        Assert.Null(RandomTableRoll.TryResolve(entries, 101));
    }

    // ---- Attack options (aim, charge, called shot) ---------------------------------------

    [Theory]
    [InlineData(false, false, false, 0)]
    [InlineData(true, false, false, 10)]
    [InlineData(false, true, false, 10)]
    [InlineData(false, false, true, -20)]
    [InlineData(true, false, true, -10)]
    [InlineData(false, true, true, -10)]
    public void OptionsModifier_Sums(bool aim, bool charge, bool called, int expected)
    {
        var result = AttackResolution.OptionsModifier(
            new AttackOptions(aim, charge, called, called ? "Head" : null), ranged: false);

        Assert.Equal(expected, result.Value);
    }

    [Fact]
    public void OptionsModifier_AimAndCharge_Refuses() =>
        Assert.Equal("aim-and-charge",
            AttackResolution.OptionsModifier(new AttackOptions(Aim: true, Charge: true), false).Refusal!.Code);

    [Fact]
    public void OptionsModifier_ChargeRanged_Refuses() =>
        Assert.Equal("charge-ranged",
            AttackResolution.OptionsModifier(new AttackOptions(Charge: true), true).Refusal!.Code);

    [Fact]
    public void OptionsModifier_CalledShotWithoutLocation_Refuses() =>
        Assert.Equal("called-location-required",
            AttackResolution.OptionsModifier(new AttackOptions(CalledShot: true), false).Refusal!.Code);

    [Fact]
    public void OptionsModifier_LocationWithoutCalledShot_Refuses() =>
        Assert.Equal("called-location-without-shot",
            AttackResolution.OptionsModifier(new AttackOptions(CalledLocation: "Head"), false).Refusal!.Code);

    [Fact]
    public void Resolve_Aim_RaisesTheTargetAndReportsTheModifier()
    {
        var result = AttackResolution.Resolve(
            40, 0, 45, Biped, "SB", 4, null, false, null, new QueueDieSource([3]), new AttackOptions(Aim: true));

        Assert.Equal(50, result.Value.Test.Target);
        Assert.True(result.Value.Hit);
        Assert.Equal(10, result.Value.Modifier);
    }

    [Fact]
    public void Resolve_CalledShot_UsesTheNamedLocationAndItsArmour()
    {
        IReadOnlyList<HitLocationBand> bands =
        [
            new(1, 15, 2, "Head"), new(16, 35, 0, "Right Arm"), new(36, 55, 0, "Left Arm"),
            new(56, 80, 0, "Body"), new(81, 90, 0, "Right Leg"), new(91, 100, 0, "Left Leg"),
        ];

        var result = AttackResolution.Resolve(
            80, 0, 47, bands, "SB", 4, null, false, null, new QueueDieSource([3]),
            new AttackOptions(CalledShot: true, CalledLocation: "head"));

        var hit = result.Value.HitResult!;
        Assert.Equal("Head", hit.Location);
        Assert.Equal(2, hit.ArmourPoints);
        Assert.True(hit.CalledShot);
        Assert.Equal(74, hit.LocationRoll);
        Assert.Equal(60, result.Value.Test.Target);
    }

    [Fact]
    public void Resolve_CalledShot_UnknownLocation_RefusesBeforeAnyDie()
    {
        var result = AttackResolution.Resolve(
            40, 0, 45, Biped, "SB", 4, null, false, null, new QueueDieSource([]),
            new AttackOptions(CalledShot: true, CalledLocation: "Tail"));

        Assert.Equal("called-location-unknown", result.Refusal!.Code);
    }

    [Fact]
    public void Resolve_NoOptions_ReportsTheCallersModifier()
    {
        var result = AttackResolution.Resolve(40, 5, 45, Biped, "SB", 4, null, false, null, new QueueDieSource([3]));

        Assert.Equal(5, result.Value.Modifier);
        Assert.False(result.Value.HitResult!.CalledShot);
    }
}
