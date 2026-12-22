using Microsoft.EntityFrameworkCore;
using Testcontainers.PostgreSql;
using WFRP.Api.Data;
using Xunit;

namespace WFRP.Api.Tests.Infrastructure;

/// <summary>One real Postgres container for the whole test run, migrated once, truncated between tests.</summary>
public class PostgresFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder()
        .WithImage("postgres:16-alpine")
        .Build();

    public string ConnectionString => _container.GetConnectionString();

    public async Task InitializeAsync()
    {
        await _container.StartAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(ConnectionString).Options;
        await using var db = new AppDbContext(options);
        await db.Database.MigrateAsync();
    }

    public async Task ResetDatabaseAsync()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(ConnectionString).Options;
        await using var db = new AppDbContext(options);
        await db.Database.ExecuteSqlRawAsync(
            "TRUNCATE TABLE \"AppUsers\", \"AllowlistEntries\", \"BlockedAccounts\", \"UserBookPreferences\", \"Characters\", \"Encounters\";");
    }

    public async Task DisposeAsync() => await _container.DisposeAsync();
}

[CollectionDefinition(Name)]
public class PostgresCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "Postgres";
}
