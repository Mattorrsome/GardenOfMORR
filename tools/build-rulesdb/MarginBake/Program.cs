namespace MarginBake;

/// <summary>Namespaced (not top-level statements) so this project's synthesized <c>Program</c>
/// class doesn't collide with <c>WFRP.Api</c>'s own top-level-statement <c>Program</c> when both
/// are referenced from the same test project (<c>ApiFactory</c> uses
/// <c>WebApplicationFactory&lt;Program&gt;</c> against <c>WFRP.Api</c>'s).</summary>
internal static class Program
{
    private static async Task<int> Main(string[] args)
    {
        if (args.Length != 1 || string.IsNullOrWhiteSpace(args[0]))
        {
            Console.Error.WriteLine("usage: dotnet run --project tools/build-rulesdb/MarginBake -- <sqlite-path>");
            return 2;
        }

        if (!File.Exists(args[0]))
        {
            Console.Error.WriteLine($"MarginBake: no such file: {args[0]}");
            return 2;
        }

        try
        {
            var report = await MarginBaker.RunAsync(args[0]);
            Console.WriteLine(report.Summary);
            return report.Passed ? 0 : 1;
        }
        catch (Exception ex)
        {
            // A clean one-line message for build.py's IngestError -- not a raw .NET stack trace
            // (a missing/duplicate Benchmark row, the empty-corpus guard, or a DB error all land
            // here).
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }
}
