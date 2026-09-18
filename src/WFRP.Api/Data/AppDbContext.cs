using Microsoft.EntityFrameworkCore;

namespace WFRP.Api.Data;

/// <summary>
/// Postgres user store. Exactly two tables this story needs. Never reference RulesDbContext
/// (SQLite, story 13) from here — two stores, two DbContexts, no cross-store joins (AD-10).
/// </summary>
public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<AllowlistEntry> AllowlistEntries => Set<AllowlistEntry>();
    public DbSet<AppUser> AppUsers => Set<AppUser>();
    public DbSet<UserBookPreference> UserBookPreferences => Set<UserBookPreference>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AllowlistEntry>(e =>
        {
            e.HasIndex(x => new { x.Provider, x.ProviderSubjectId }).IsUnique();
        });

        modelBuilder.Entity<AppUser>(e =>
        {
            e.HasIndex(x => new { x.Provider, x.ProviderSubjectId }).IsUnique();
            e.HasIndex(x => x.DisplayName).IsUnique();
        });

        modelBuilder.Entity<UserBookPreference>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.SourceBookCode }).IsUnique();
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
