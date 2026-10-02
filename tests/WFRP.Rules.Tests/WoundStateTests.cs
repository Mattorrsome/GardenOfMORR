using System.Text.Json;
using WFRP.Rules.Combat;
using Xunit;

namespace WFRP.Rules.Tests;

public class WoundStateTests
{
    [Fact]
    public void Classify_HandlesEveryCaseInTheFixture()
    {
        foreach (var c in FixtureFile.DerivedValues().GetProperty("woundState").EnumerateArray())
        {
            var actual = WoundState.Classify(c.GetProperty("current").GetInt32(), c.GetProperty("max").GetInt32());
            Assert.Equal(c.GetProperty("expected").GetString(), actual.ToString());
        }
    }

    [Fact]
    public void Apply_HandlesEveryCaseInTheFixture()
    {
        foreach (var c in FixtureFile.DerivedValues().GetProperty("damageApplication").EnumerateArray())
        {
            var r = DamageApplication.Apply(
                c.GetProperty("raw").GetInt32(), c.GetProperty("tb").GetInt32(),
                c.GetProperty("armourPoints").GetInt32(), c.GetProperty("woundsBefore").GetInt32());

            var note = c.GetProperty("note").GetString();
            Assert.True(c.GetProperty("expectedReduced").GetInt32() == r.Reduced, note);
            Assert.True(c.GetProperty("expectedWoundsAfter").GetInt32() == r.WoundsAfter, note);
            Assert.True(c.GetProperty("expectedCritical").GetBoolean() == r.CriticalOffered, note);
            var cv = c.GetProperty("expectedCriticalValue");
            Assert.True((cv.ValueKind == JsonValueKind.Null ? (int?)null : cv.GetInt32()) == r.CriticalValue, note);
        }
    }
}
