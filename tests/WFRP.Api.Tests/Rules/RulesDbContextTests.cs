using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data.Rules;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Filtering;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

public class RulesDbContextTests
{
    private sealed class UnrestrictedBooks : IBookFilter
    {
        public bool IsUnrestricted => true;
        public IReadOnlyList<int> BookIds => [];
        public IReadOnlyList<string> BookCodes => [];
        public bool ExplicitlyEmpty => false;
        public string CacheKey => "all";
    }

    private static RulesDbContext OpenReadOnly() => new(
        new DbContextOptionsBuilder<RulesDbContext>()
            .UseSqlite($"Data Source={RulesDbArtifact.Path};Mode=ReadOnly")
            .Options,
        new UnrestrictedBooks());

    [Fact]
    public void SaveChanges_Throws()
    {
        using var db = OpenReadOnly();
        Assert.Throws<InvalidOperationException>(() => db.SaveChanges());
        Assert.Throws<InvalidOperationException>(() => db.SaveChanges(acceptAllChangesOnSuccess: true));
    }

    [Fact]
    public async Task SaveChangesAsync_Throws()
    {
        using var db = OpenReadOnly();
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.SaveChangesAsync());
        await Assert.ThrowsAsync<InvalidOperationException>(
            () => db.SaveChangesAsync(acceptAllChangesOnSuccess: true));
    }

    [Fact]
    public void RulesDbContext_HasNoMigrations()
    {
        // tools/build-rulesdb/schema.py owns this schema outright. A migration history here would
        // be a second owner of it.
        using var db = OpenReadOnly();
        Assert.Empty(db.Database.GetMigrations());
    }
}

[Collection(PostgresCollection.Name)]
public class CareerReferenceTests(PostgresFixture fixture)
{
    [Fact]
    public async Task PolymorphicCareerSlug_ResolvesBothFamilies_AndNeitherWhenItNamesNothing()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<RulesDbContext>();

        var resolved = await CareerReferences.ResolveAsync(db, ["outlaw", "thrall", "not-a-career"]);

        Assert.Equal(CareerRef.Career, resolved["outlaw"].Kind);
        Assert.Equal(CareerRef.CreatureCareer, resolved["thrall"].Kind);
        Assert.False(resolved.ContainsKey("not-a-career"));
    }
}

public class EffectiveValueTests
{
    private static readonly SourceBook Book = new() { Id = 1, Code = "WFRPCore", Title = "WFRP Core book" };

    private static Skill SkillOn(string characteristic) => new()
    {
        Slug = "test-skill", Name = "Test Skill", Characteristic = characteristic,
        Type = "Basic", Description = "", SourceBook = Book,
    };

    private static StatBlockDetailDto Project(int? characteristicValue, string characteristic, int mastery)
    {
        var statBlock = new StatBlock
        {
            Slug = "test", Name = "Test", Kind = "Creature",
            HitLocationTableCode = "OWB:AP-1", SourceBook = Book,
            Characteristics = new StatBlockCharacteristics { Int = characteristicValue, Ag = characteristicValue },
            Skills = [new StatBlockSkill { GroupIndex = 0, Skill = SkillOn(characteristic), Mastery = mastery }],
        };
        return statBlock.ToDetail(null, new Dictionary<string, WFRP.Rules.Derived.SkillDef>
        {
            ["test-skill"] = new("test-skill", "Test Skill", characteristic, IsBasic: true),
        });
    }

    [Fact]
    public void EffectiveValue_ComesFromTheCore()
    {
        var skill = Project(35, "Int", 10).Skills.Single();
        Assert.Equal(WFRP.Rules.Derived.Characteristics.EffectiveSkillValue(35, 10), skill.EffectiveValue);
        Assert.Equal(45, skill.EffectiveValue);
    }

    [Fact]
    public void EffectiveValue_OnAnAbsentCharacteristic_IsNull_NeverCoalesced()
    {
        // A Skeleton cannot take an Intelligence test at all; zero would say it can and always fails.
        Assert.Null(Project(null, "Int", 10).Skills.Single().EffectiveValue);
    }

    [Fact]
    public void EffectiveValue_OnAGenuineZero_IsTheMasteryNotNull()
    {
        Assert.Equal(10, Project(0, "Int", 10).Skills.Single().EffectiveValue);
    }
}
