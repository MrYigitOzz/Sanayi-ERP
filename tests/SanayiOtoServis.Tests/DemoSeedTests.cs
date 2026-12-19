using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Features;

namespace SanayiOtoServis.Tests;

public sealed class DemoSeedTests
{
    private sealed class TestEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "tests";
        public string ContentRootPath { get; set; } = Directory.GetCurrentDirectory();
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = new Microsoft.Extensions.FileProviders.NullFileProvider();
    }

    private static ServiceProvider BuildProvider(string databaseName, TenantScope scope)
    {
        var services = new ServiceCollection();
        services.AddSingleton(scope);
        services.AddSingleton<IConfiguration>(new ConfigurationBuilder().Build());
        services.AddSingleton<IDataProtectionProvider>(new EphemeralDataProtectionProvider());
        services.AddSingleton<PasswordVaultService>();
        services.AddScoped(_ => new AppDbContext(
            new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(databaseName).Options, scope));
        return services.BuildServiceProvider();
    }

    [Fact]
    public async Task Development_SeedsThreePlans_AndIsIdempotent()
    {
        var scope = new TenantScope();
        using var provider = BuildProvider(Guid.NewGuid().ToString("N"), scope);
        var environment = new TestEnvironment("Development");
        var configuration = new ConfigurationBuilder().Build();

        await DemoSeed.SeedAsync(provider, environment, configuration, NullLogger.Instance);
        await DemoSeed.SeedAsync(provider, environment, configuration, NullLogger.Instance);

        using var checkScope = provider.CreateScope();
        var db = checkScope.ServiceProvider.GetRequiredService<AppDbContext>();
        var demos = await db.Businesses.Where(x => x.Slug.StartsWith("demo-")).ToListAsync();
        var subscriptions = await db.Subscriptions.IgnoreQueryFilters().ToListAsync();
        Assert.Equal(3, demos.Count);
        Assert.Equal(3, subscriptions.Count);
        Assert.All(demos, business =>
        {
            Assert.Equal("Kocaeli", business.City);
            Assert.Equal("Gebze", business.District);
            Assert.Equal("Cumhuriyet Mahallesi İstiklal Caddesi", business.AddressLine);
        });
        Assert.Contains(subscriptions, x => x.PlanCode == "starter");
        Assert.Contains(subscriptions, x => x.PlanCode == "professional");
        Assert.Contains(subscriptions, x => x.PlanCode == "enterprise");
        Assert.All(subscriptions, x => Assert.Equal(0, x.MonthlyPrice));
        Assert.All(subscriptions, x => Assert.True(x.BaseMonthlyPrice > 0));
        Assert.Equal(3, await db.Users.CountAsync(x => x.Email.StartsWith("demo.")));
        Assert.True(await db.Users.AnyAsync(x => x.Email == DemoSeed.PlatformEmail && x.IsPlatformOwner));
    }

    [Fact]
    public async Task Production_DoesNotSeedUnlessExplicitlyEnabled()
    {
        var scope = new TenantScope();
        using var provider = BuildProvider(Guid.NewGuid().ToString("N"), scope);
        await DemoSeed.SeedAsync(provider, new TestEnvironment("Production"), new ConfigurationBuilder().Build(), NullLogger.Instance);
        using var checkScope = provider.CreateScope();
        var db = checkScope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.Businesses.ToListAsync());
        Assert.Empty(await db.Users.ToListAsync());
    }
}
