using System.Diagnostics;

namespace WFRP.Api.Tests.Infrastructure;

/// <summary>
/// The real <c>rules.sqlite</c>, built once per test run from the committed seed by
/// <c>tools/build-rulesdb/build.py</c> — `verification.md` §3's "integration tests … with the real
/// rules.sqlite". A repo-root artifact from a previous build is used if the builder is not
/// available on this machine; there is no fake or trimmed fixture, because a book filter and an
/// enrichment projection that only ever see synthetic rows prove nothing about the corpus.
/// </summary>
public static class RulesDbArtifact
{
    private static readonly Lazy<string> Artifact = new(Build, LazyThreadSafetyMode.ExecutionAndPublication);

    public static string Path => Artifact.Value;

    public static readonly string RepoRoot = FindRepoRoot();

    private static string Build()
    {
        var target = System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"wfrp-rules-{Guid.NewGuid():N}.sqlite");
        var (built, stderr) = Run("uv", $"run --with jsonschema --with referencing \"{System.IO.Path.Combine(RepoRoot, "tools", "build-rulesdb", "build.py")}\" --out \"{target}\"");

        if (built && File.Exists(target))
        {
            return target;
        }

        var committed = System.IO.Path.Combine(RepoRoot, "rules.sqlite");
        if (File.Exists(committed))
        {
            return committed;
        }

        throw new InvalidOperationException(
            $"Could not build rules.sqlite (tried `uv run … build.py --out {target}`) and no artifact " +
            $"exists at {committed}. Run `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` " +
            $"first. Build stderr: {(string.IsNullOrWhiteSpace(stderr) ? "(none captured)" : stderr)}");
    }

    private static (bool Success, string Stderr) Run(string file, string args)
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo(file, args)
            {
                WorkingDirectory = RepoRoot,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            });

            if (process is null)
            {
                return (false, "");
            }

            // Both streams must be drained concurrently with the wait, or a chatty stdout fills
            // its OS pipe buffer and deadlocks this thread against the process it's waiting on.
            _ = process.StandardOutput.ReadToEndAsync();
            var stderrTask = process.StandardError.ReadToEndAsync();
            var exited = process.WaitForExit((int)TimeSpan.FromMinutes(5).TotalMilliseconds);
            if (!exited)
            {
                process.Kill(entireProcessTree: true);
                return (false, $"timed out after 5 minutes.{stderrTask.Result}");
            }

            return (process.ExitCode == 0, stderrTask.Result);
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    private static string FindRepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(System.IO.Path.Combine(dir.FullName, "WFRP.sln")))
        {
            dir = dir.Parent;
        }

        return dir?.FullName ?? throw new InvalidOperationException("WFRP.sln not found above the test output directory.");
    }
}
