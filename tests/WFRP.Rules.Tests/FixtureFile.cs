using System.Text.Json;

namespace WFRP.Rules.Tests;

/// <summary>Loads the committed test fixtures from the test output directory.</summary>
internal static class FixtureFile
{
    public static JsonElement DerivedValues() =>
        JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fixtures", "derived-values.fixture.json"))).RootElement;

    public static IReadOnlyDictionary<string, string> TradeCharacteristics() =>
        JsonSerializer.Deserialize<Dictionary<string, string>>(
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fixtures", "trade_characteristics.json")))!;
}
