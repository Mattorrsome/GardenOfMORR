using System.Xml.Linq;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>
/// Spine AD-1: <c>WFRP.Rules</c> references no project and no framework package. Asserted by
/// reading the .csproj XML directly, not by inspection alone — this is meant to catch drift
/// years from now, not just today.
/// </summary>
public class ProjectStructureTests
{
    [Fact]
    public void WfrpRulesCsproj_HasNoProjectReferences()
    {
        var doc = LoadRulesCsproj();
        var projectReferences = doc.Descendants("ProjectReference").ToList();

        Assert.Empty(projectReferences);
    }

    [Fact]
    public void WfrpRulesCsproj_HasNoAspNetOrEfCorePackageReference()
    {
        var doc = LoadRulesCsproj();
        var disallowed = doc.Descendants("PackageReference")
            .Select(e => e.Attribute("Include")?.Value ?? string.Empty)
            .Where(include =>
                include.StartsWith("Microsoft.AspNetCore.", StringComparison.OrdinalIgnoreCase) ||
                include.StartsWith("Microsoft.EntityFrameworkCore", StringComparison.OrdinalIgnoreCase))
            .ToList();

        Assert.Empty(disallowed);
    }

    private static XDocument LoadRulesCsproj()
    {
        var path = Path.Combine(RepositoryRoot(), "src", "WFRP.Rules", "WFRP.Rules.csproj");
        Assert.True(File.Exists(path), $"Could not find WFRP.Rules.csproj at {path}");
        return XDocument.Load(path);
    }

    private static string RepositoryRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "WFRP.sln")))
        {
            dir = dir.Parent;
        }

        if (dir is null)
        {
            throw new InvalidOperationException("Could not locate repository root (WFRP.sln) above the test output directory.");
        }

        return dir.FullName;
    }
}
