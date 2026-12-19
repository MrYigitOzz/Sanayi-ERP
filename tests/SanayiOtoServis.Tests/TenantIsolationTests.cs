using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Tests;

public sealed class TenantIsolationTests
{
    private static AppDbContext CreateContext(string databaseName, Guid? tenantId, Guid? userId = null)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(databaseName)
            .Options;
        return new AppDbContext(options, new TenantScope { TenantId = tenantId, UserId = userId, BranchId = tenantId });
    }

    private static async Task<(Guid TenantA, Guid TenantB, Guid CustomerA, Guid CustomerB, Guid WorkOrderA, Guid WorkOrderB)> SeedTwoTenantsAsync(string databaseName)
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var customerA = Guid.NewGuid();
        var customerB = Guid.NewGuid();
        var workOrderA = Guid.NewGuid();
        var workOrderB = Guid.NewGuid();

        await using (var db = CreateContext(databaseName, tenantA, Guid.NewGuid()))
        {
            db.Customers.Add(new Customer { Id = customerA, FirstName = "Ali", LastName = "A" });
            db.WorkOrders.Add(new WorkOrder { Id = workOrderA, Number = "A-100", CustomerId = customerA, VehicleId = Guid.NewGuid() });
            db.InventoryParts.Add(new InventoryPart { Sku = "A-1", Name = "A parçası", QuantityOnHand = 2, CostPrice = 10, SalePrice = 20 });
            await db.SaveChangesAsync();
        }

        await using (var db = CreateContext(databaseName, tenantB, Guid.NewGuid()))
        {
            db.Customers.Add(new Customer { Id = customerB, FirstName = "Bora", LastName = "B" });
            db.WorkOrders.Add(new WorkOrder { Id = workOrderB, Number = "B-200", CustomerId = customerB, VehicleId = Guid.NewGuid() });
            db.InventoryParts.Add(new InventoryPart { Sku = "B-1", Name = "B parçası", QuantityOnHand = 3, CostPrice = 11, SalePrice = 21 });
            await db.SaveChangesAsync();
        }

        return (tenantA, tenantB, customerA, customerB, workOrderA, workOrderB);
    }

    [Fact]
    public async Task QueryFilters_ReturnOnlyCurrentTenantRows()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedTwoTenantsAsync(databaseName);

        await using var db = CreateContext(databaseName, seed.TenantA);
        Assert.Equal(seed.CustomerA, Assert.Single(await db.Customers.ToListAsync()).Id);
        Assert.Equal(seed.WorkOrderA, Assert.Single(await db.WorkOrders.ToListAsync()).Id);
        Assert.Equal("A-1", Assert.Single(await db.InventoryParts.ToListAsync()).Sku);
    }

    [Fact]
    public async Task CrossTenantLookupById_ReturnsNull()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedTwoTenantsAsync(databaseName);

        await using var db = CreateContext(databaseName, seed.TenantA);
        Assert.Null(await db.Customers.SingleOrDefaultAsync(x => x.Id == seed.CustomerB));
        Assert.Null(await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == seed.WorkOrderB));
        Assert.Empty(await db.InventoryParts.Where(x => x.Sku == "B-1").ToListAsync());
    }

    [Fact]
    public async Task NoTenantScope_SeesNoTenantRows()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedTwoTenantsAsync(databaseName);

        await using var db = CreateContext(databaseName, null);
        Assert.Empty(await db.Customers.ToListAsync());
        Assert.Empty(await db.WorkOrders.ToListAsync());
        Assert.Empty(await db.InventoryParts.ToListAsync());

        // The platform console must opt in explicitly; the default is deny.
        Assert.Equal(2, await db.Customers.IgnoreQueryFilters().CountAsync());
    }

    [Fact]
    public async Task IgnoreQueryFilters_IsExplicitCrossTenantAccess()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedTwoTenantsAsync(databaseName);

        await using var db = CreateContext(databaseName, seed.TenantA);
        var all = await db.Customers.IgnoreQueryFilters().OrderBy(x => x.FirstName).ToListAsync();
        Assert.Equal(2, all.Count);
        Assert.Contains(all, x => x.Id == seed.CustomerA);
        Assert.Contains(all, x => x.Id == seed.CustomerB);
    }

    [Fact]
    public void EveryTenantEntity_HasAGlobalQueryFilter()
    {
        using var db = CreateContext(Guid.NewGuid().ToString("N"), Guid.NewGuid());
        var tenantTypes = db.Model.GetEntityTypes()
            .Where(x => typeof(ITenantEntity).IsAssignableFrom(x.ClrType))
            .ToList();

        Assert.NotEmpty(tenantTypes);
        foreach (var entityType in tenantTypes)
            Assert.NotEmpty(entityType.GetDeclaredQueryFilters());
    }

    [Fact]
    public async Task EveryTenantEntity_RowIsHiddenFromOtherTenants()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var entityTypes = new List<Type>();

        await using (var db = CreateContext(databaseName, tenantA))
        {
            entityTypes = db.Model.GetEntityTypes()
                .Where(x => typeof(ITenantEntity).IsAssignableFrom(x.ClrType))
                .Select(x => x.ClrType)
                .ToList();
            foreach (var type in entityTypes)
            {
                var entity = Activator.CreateInstance(type)!;
                ((ITenantEntity)entity).TenantId = tenantA;
                db.Add(entity);
            }
            await db.SaveChangesAsync();
        }

        await using (var tenantAContext = CreateContext(databaseName, tenantA))
        {
            foreach (var type in entityTypes)
                Assert.Single(QueryAll(tenantAContext, type));
        }

        await using (var tenantBContext = CreateContext(databaseName, tenantB))
        {
            foreach (var type in entityTypes)
                Assert.Empty(QueryAll(tenantBContext, type));
        }
    }

    private static List<object> QueryAll(AppDbContext db, Type entityType)
    {
        var setMethod = typeof(DbContext).GetMethod(nameof(DbContext.Set), Type.EmptyTypes)!.MakeGenericMethod(entityType);
        var set = (System.Collections.IEnumerable)setMethod.Invoke(db, null)!;
        return set.Cast<object>().ToList();
    }

    [Fact]
    public async Task SaveChanges_RejectsCrossTenantInsert()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();

        await using var db = CreateContext(databaseName, tenantA);
        db.Customers.Add(new Customer { TenantId = tenantB, FirstName = "Sızıntı", LastName = "Denemesi" });

        await Assert.ThrowsAsync<InvalidOperationException>(() => db.SaveChangesAsync());
    }
}
