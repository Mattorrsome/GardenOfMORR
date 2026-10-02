using WFRP.Rules.Advancement;
using Xunit;

namespace WFRP.Rules.Tests;

public class CareerPathTests
{
    private static (string From, string To)[] E(params string[] pairs) =>
        [.. pairs.Select(p => p.Split('>')).Select(p => (p[0], p[1]))];

    [Fact]
    public void ShortestPath_UniqueRoute_ListsBothEndpointsInOrder()
    {
        var edges = E("a>b", "b>c", "c>d", "a>x");

        Assert.Equal(["a", "b", "c", "d"], CareerPaths.ShortestPath(edges, "a", "d"));
    }

    [Fact]
    public void ShortestPath_PrefersFewerHops()
    {
        var edges = E("a>b", "b>c", "c>d", "a>d");

        Assert.Equal(["a", "d"], CareerPaths.ShortestPath(edges, "a", "d"));
    }

    [Fact]
    public void ShortestPath_TiedRoutes_ExpandsNeighboursInOrdinalSlugOrder()
    {
        // Two 2-hop routes a→m→z and a→b→z; edge order in the input must not matter.
        var forward = E("a>m", "a>b", "m>z", "b>z");
        var reversed = forward.Reverse().ToArray();

        Assert.Equal(["a", "b", "z"], CareerPaths.ShortestPath(forward, "a", "z"));
        Assert.Equal(["a", "b", "z"], CareerPaths.ShortestPath(reversed, "a", "z"));
    }

    [Fact]
    public void ShortestPath_OrdinalNotCultureOrder()
    {
        // Ordinal: "B" (0x42) sorts before "a" (0x61); a culture comparer would put "a" first.
        var edges = E("s>a", "s>B", "a>t", "B>t");

        Assert.Equal(["s", "B", "t"], CareerPaths.ShortestPath(edges, "s", "t"));
    }

    [Fact]
    public void ShortestPath_EdgesAreDirected_NoPathIsNull()
    {
        var edges = E("a>b", "c>b");

        Assert.Null(CareerPaths.ShortestPath(edges, "b", "a"));
        Assert.Null(CareerPaths.ShortestPath(edges, "a", "c"));
    }

    [Fact]
    public void ShortestPath_SameCareer_IsOneElementPath()
    {
        Assert.Equal(["a"], CareerPaths.ShortestPath(E("a>b"), "a", "a"));
    }

    [Fact]
    public void ShortestPath_UnknownNode_IsNull()
    {
        Assert.Null(CareerPaths.ShortestPath(E("a>b"), "nope", "b"));
        Assert.Null(CareerPaths.ShortestPath(E("a>b"), "a", "nope"));
    }

    [Fact]
    public void ShortestPath_Cycles_Terminate()
    {
        var edges = E("a>b", "b>a", "b>c", "c>a", "c>c");

        Assert.Equal(["a", "b", "c"], CareerPaths.ShortestPath(edges, "a", "c"));
        Assert.Null(CareerPaths.ShortestPath(edges, "a", "q"));
    }
}
