using System.Linq.Expressions;
using System.Reflection;
using Microsoft.EntityFrameworkCore;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Filtering;

namespace WFRP.Api.Data.Rules;

/// <summary>
/// The read-only rules artifact (`rules.sqlite`, story 8's build output).
///
/// Mapped by Fluent API against <c>tools/build-rulesdb/schema.py</c>'s actual DDL — the thing the
/// loader built and the thing the file actually contains — never against `data-model.md`'s prose,
/// which has drifted from it in small real ways.
///
/// **It never writes.** AD-9 is enforced twice: the connection is opened <c>Mode=ReadOnly</c>
/// (Program.cs) and <see cref="SaveChanges()"/> throws here. It has, and must never gain, EF Core
/// migrations — <c>schema.py</c> owns the schema outright.
///
/// **Book filtering lives here and only here** (AD-10): one global query filter over every
/// <see cref="IBookScoped"/> entity, added in a loop so a new table cannot be added without it.
/// The saved-character exemption story 14 needs is the ordinary EF Core
/// <c>.IgnoreQueryFilters()</c> on this same context — no second code path, no per-entity opt-out.
/// </summary>
public class RulesDbContext(DbContextOptions<RulesDbContext> options, IBookFilter books)
    : DbContext(options)
{
    private static readonly MethodInfo BookScopedFilterMethod =
        typeof(RulesDbContext).GetMethod(nameof(BookScopedFilter), BindingFlags.NonPublic | BindingFlags.Instance)!;

    public DbSet<SourceBook> SourceBooks => Set<SourceBook>();
    public DbSet<Race> Races => Set<Race>();
    public DbSet<Skill> Skills => Set<Skill>();
    public DbSet<Talent> Talents => Set<Talent>();
    public DbSet<SpecialRule> SpecialRules => Set<SpecialRule>();
    public DbSet<TestBonus> TestBonuses => Set<TestBonus>();
    public DbSet<Insanity> Insanities => Set<Insanity>();
    public DbSet<PermanentInjury> PermanentInjuries => Set<PermanentInjury>();
    public DbSet<CriticalEffect> CriticalEffects => Set<CriticalEffect>();

    public DbSet<WeaponQuality> WeaponQualities => Set<WeaponQuality>();
    public DbSet<Weapon> Weapons => Set<Weapon>();
    public DbSet<WeaponQualityLink> WeaponQualityLinks => Set<WeaponQualityLink>();
    public DbSet<Armour> Armour => Set<Armour>();
    public DbSet<Trapping> Trappings => Set<Trapping>();

    public DbSet<Lore> Lores => Set<Lore>();
    public DbSet<Spell> Spells => Set<Spell>();

    public DbSet<Career> Careers => Set<Career>();
    public DbSet<CareerAdvance> CareerAdvances => Set<CareerAdvance>();
    public DbSet<CareerSkillOption> CareerSkillOptions => Set<CareerSkillOption>();
    public DbSet<CareerTalentOption> CareerTalentOptions => Set<CareerTalentOption>();
    public DbSet<CareerTalentOptionFrom> CareerTalentOptionFroms => Set<CareerTalentOptionFrom>();
    public DbSet<CareerTrappingOption> CareerTrappingOptions => Set<CareerTrappingOption>();
    public DbSet<CareerExit> CareerExits => Set<CareerExit>();

    public DbSet<CreatureCareer> CreatureCareers => Set<CreatureCareer>();
    public DbSet<CreatureCareerAdvance> CreatureCareerAdvances => Set<CreatureCareerAdvance>();
    public DbSet<CreatureCareerSkillOption> CreatureCareerSkillOptions => Set<CreatureCareerSkillOption>();
    public DbSet<CreatureCareerTalentOption> CreatureCareerTalentOptions => Set<CreatureCareerTalentOption>();
    public DbSet<CreatureCareerTalentOptionFrom> CreatureCareerTalentOptionFroms => Set<CreatureCareerTalentOptionFrom>();
    public DbSet<CreatureCareerTrappingOption> CreatureCareerTrappingOptions => Set<CreatureCareerTrappingOption>();
    public DbSet<CreatureCareerExit> CreatureCareerExits => Set<CreatureCareerExit>();

    public DbSet<RandomTable> RandomTables => Set<RandomTable>();
    public DbSet<RandomTableEntry> RandomTableEntries => Set<RandomTableEntry>();

    public DbSet<StatBlock> StatBlocks => Set<StatBlock>();
    public DbSet<StatBlockCharacteristics> StatBlockCharacteristics => Set<StatBlockCharacteristics>();
    public DbSet<StatBlockSkill> StatBlockSkills => Set<StatBlockSkill>();
    public DbSet<StatBlockTalent> StatBlockTalents => Set<StatBlockTalent>();
    public DbSet<StatBlockWeapon> StatBlockWeapons => Set<StatBlockWeapon>();
    public DbSet<StatBlockArmour> StatBlockArmour => Set<StatBlockArmour>();
    public DbSet<StatBlockTrapping> StatBlockTrappings => Set<StatBlockTrapping>();
    public DbSet<StatBlockSpecialRule> StatBlockSpecialRules => Set<StatBlockSpecialRule>();
    public DbSet<StatBlockLore> StatBlockLores => Set<StatBlockLore>();
    public DbSet<StatBlockSpell> StatBlockSpells => Set<StatBlockSpell>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        // The DDL's table names are the CLR type names; nothing here is pluralised.
        foreach (var entity in b.Model.GetEntityTypes())
        {
            entity.SetTableName(entity.ClrType.Name);
        }

        b.Entity<Career>().HasMany(c => c.Exits).WithOne(e => e.FromCareer).HasForeignKey(e => e.FromCareerId);
        b.Entity<CareerExit>().HasOne(e => e.ToCareer).WithMany(c => c.Entries).HasForeignKey(e => e.ToCareerId);
        b.Entity<CreatureCareer>().HasMany(c => c.Exits).WithOne(e => e.FromCreatureCareer).HasForeignKey(e => e.FromCreatureCareerId);
        b.Entity<CreatureCareerExit>().HasOne(e => e.ToCreatureCareer).WithMany().HasForeignKey(e => e.ToCreatureCareerId);
        b.Entity<CareerTrappingOption>().HasMany(o => o.Items).WithOne(i => i.Option).HasForeignKey(i => i.CareerTrappingOptionId);
        b.Entity<CreatureCareerTrappingOption>().HasMany(o => o.Items).WithOne(i => i.Option).HasForeignKey(i => i.CreatureCareerTrappingOptionId);
        b.Entity<RandomTable>().HasOne(t => t.Successor).WithMany().HasForeignKey(t => t.SupersededBy);
        b.Entity<StatBlock>().HasOne(s => s.Characteristics).WithOne(c => c.StatBlock).HasForeignKey<StatBlockCharacteristics>(c => c.StatBlockId);
        b.Entity<StatBlock>().HasMany(s => s.Armour).WithOne(a => a.StatBlock).HasForeignKey(a => a.StatBlockId);

        // AD-10: added once, over every book-scoped entity, so a new table cannot be mapped
        // without it and no endpoint has to remember anything.
        foreach (var entity in b.Model.GetEntityTypes()
                     .Where(t => typeof(IBookScoped).IsAssignableFrom(t.ClrType)))
        {
            var filter = (LambdaExpression)BookScopedFilterMethod
                .MakeGenericMethod(entity.ClrType).Invoke(this, null)!;
            b.Entity(entity.ClrType).HasQueryFilter(filter);
        }
    }

    private Expression<Func<T, bool>> BookScopedFilter<T>() where T : class, IBookScoped
        => x => books.IsUnrestricted || books.BookIds.Contains(x.SourceBookId);

    private static InvalidOperationException ReadOnly() => new(
        "RulesDbContext is read-only: rules.sqlite is an immutable build artifact (AD-9). " +
        "Anything derived and worth keeping is computed at build time or cached in Postgres.");

    public override int SaveChanges() => throw ReadOnly();

    public override int SaveChanges(bool acceptAllChangesOnSuccess) => throw ReadOnly();

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
        => throw ReadOnly();

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
        => throw ReadOnly();
}
