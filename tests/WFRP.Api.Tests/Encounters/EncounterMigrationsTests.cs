using System.Text.Json.Nodes;
using WFRP.Api.Encounters;
using Xunit;

namespace WFRP.Api.Tests.Encounters;

/// <summary>The chain is pure and shaped now (nothing is registered for real: v1 has no predecessor).
/// Synthetic high version numbers keep these steps clear of the real chain.</summary>
public class EncounterMigrationsTests
{
    [Fact]
    public void Migrate_AppliesEveryRegisteredStepInOrder()
    {
        EncounterMigrations.Register(70, n => { n["trail"] = "70"; return n; });
        EncounterMigrations.Register(71, n => { n["trail"] = n["trail"] + ">71"; return n; });

        var migrated = EncounterMigrations.Migrate(new JsonObject(), 70, 72);

        Assert.Equal("70>71", migrated["trail"]!.GetValue<string>());
    }

    [Fact]
    public void Migrate_MissingStep_Refuses()
    {
        EncounterMigrations.Register(80, n => n);

        var ex = Assert.Throws<InvalidOperationException>(() => EncounterMigrations.Migrate(new JsonObject(), 80, 82));

        Assert.Contains("81", ex.Message);
    }

    [Fact]
    public void CurrentVersion_IsOne_AndIndependentOfCharacters()
    {
        Assert.Equal(1, EncounterSchemaValidator.CurrentVersion);
        Assert.Equal(4, WFRP.Api.Characters.CharacterSchemaValidator.CurrentVersion);
    }
}
