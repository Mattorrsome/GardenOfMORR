using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace WFRP.Api.Data;

/// <summary>
/// Design-time only, for `dotnet ef migrations add`. The connection string here is never used to
/// connect to anything — EF only needs a syntactically valid one to build the model. The real
/// connection string comes from user-secrets/environment variables at runtime (Program.cs).
/// </summary>
public class AppDbContextFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql("Host=localhost;Database=design_time_only;Username=design;Password=design")
            .Options;
        return new AppDbContext(options);
    }
}
