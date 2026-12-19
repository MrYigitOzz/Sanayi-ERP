using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Loads the editable plan catalog from the database into the process-wide snapshot used by
/// billing and feature gating, and seeds the table from the built-in defaults on first run.
/// </summary>
public static class PlanCatalog
{
    public static async Task SeedAndLoadAsync(AppDbContext db, CancellationToken ct = default)
    {
        if (!await db.ServicePlans.AnyAsync(ct))
        {
            var order = 0;
            foreach (var plan in SubscriptionPlans.BuiltIn)
                db.ServicePlans.Add(FromPlan(plan, order++));
            await db.SaveChangesAsync(ct);
        }
        await RefreshAsync(db, ct);
    }

    public static async Task RefreshAsync(AppDbContext db, CancellationToken ct = default)
    {
        var rows = await db.ServicePlans.AsNoTracking().Where(x => x.IsActive).OrderBy(x => x.SortOrder).ThenBy(x => x.Code).ToListAsync(ct);
        if (rows.Count == 0) { SubscriptionPlans.UseDefaults(); return; }
        SubscriptionPlans.UseCatalog(rows.Select(ToPlan));
    }

    public static SubscriptionPlan ToPlan(ServicePlan row) => new(
        row.Code, row.Name, row.MonthlyPrice, row.YearlyPrice, row.Currency, row.Description,
        row.FeaturesCsv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries), row.MaxUsers);

    public static ServicePlan FromPlan(SubscriptionPlan plan, int sortOrder) => new()
    {
        Code = plan.Code,
        Name = plan.Name,
        MonthlyPrice = plan.MonthlyPrice,
        YearlyPrice = plan.YearlyPrice,
        Currency = plan.Currency,
        Description = plan.Description,
        FeaturesCsv = string.Join(',', plan.Features),
        MaxUsers = plan.MaxUsers,
        SortOrder = sortOrder
    };
}
