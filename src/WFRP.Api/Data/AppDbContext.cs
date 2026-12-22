using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace WFRP.Api.Data;

/// <summary>
/// Postgres user store. Exactly two tables this story needs. Never reference RulesDbContext
/// (SQLite, story 13) from here — two stores, two DbContexts, no cross-store joins (AD-10).
/// </summary>
public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options), IDataProtectionKeyContext
{
    public DbSet<AllowlistEntry> AllowlistEntries => Set<AllowlistEntry>();
    public DbSet<BlockedAccount> BlockedAccounts => Set<BlockedAccount>();
    public DbSet<AppUser> AppUsers => Set<AppUser>();
    public DbSet<UserBookPreference> UserBookPreferences => Set<UserBookPreference>();
    public DbSet<CharacterDocument> Characters => Set<CharacterDocument>();
    public DbSet<EncounterDocument> Encounters => Set<EncounterDocument>();

    // Story 28: the Data Protection key ring, so cookies and antiforgery tokens survive a restart.
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AllowlistEntry>(e =>
        {
            e.HasIndex(x => new { x.Provider, x.ProviderSubjectId }).IsUnique();
        });

        modelBuilder.Entity<BlockedAccount>(e =>
        {
            e.HasIndex(x => new { x.Provider, x.ProviderSubjectId }).IsUnique();
        });

        modelBuilder.Entity<AppUser>(e =>
        {
            e.HasIndex(x => new { x.Provider, x.ProviderSubjectId }).IsUnique();
            e.HasIndex(x => x.DisplayName).IsUnique();
            e.Property(x => x.PlayersRollInitiative).HasDefaultValue(false);
        });

        modelBuilder.Entity<UserBookPreference>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.SourceBookCode }).IsUnique();
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<CharacterDocument>(e =>
        {
            // jsonb, not text: real Postgres JSON storage, matching data-model.md §2's
            // `Character(... Data jsonb ...)` — a GIN index is future work, no query needs one yet.
            e.Property(x => x.Document).HasColumnType("jsonb");
            e.Property(x => x.Version).IsRowVersion(); // Npgsql maps a uint row version to xmin: no column
            e.HasIndex(x => x.OwnerId);
            e.HasIndex(x => new { x.OwnerId, x.Kind });
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<EncounterDocument>(e =>
        {
            e.ToTable("Encounters");
            e.Property(x => x.Document).HasColumnType("jsonb");
            e.Property(x => x.Version).IsRowVersion(); // Npgsql maps a uint row version to xmin: no column
            e.HasIndex(x => x.OwnerId);
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
