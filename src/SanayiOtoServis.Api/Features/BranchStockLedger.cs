using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Keeps per-branch stock and the tenant-wide part total in sync. Every stock mutation
/// goes through here so a branch can never drift from the total shown in reports.
/// </summary>
public static class BranchStockLedger
{
    public static async Task<decimal> AvailableAsync(AppDbContext db, Guid branchId, Guid partId, CancellationToken ct = default)
    {
        var value = await db.BranchStocks.Where(x => x.BranchId == branchId && x.PartId == partId)
            .Select(x => (decimal?)x.QuantityOnHand).FirstOrDefaultAsync(ct);
        return value ?? 0m;
    }

    /// <summary>Applies a delta to one branch and mirrors it on the part total.</summary>
    public static async Task ApplyAsync(AppDbContext db, Guid branchId, InventoryPart part, decimal delta, CancellationToken ct = default)
    {
        if (delta == 0) return;
        var row = await db.BranchStocks.SingleOrDefaultAsync(x => x.BranchId == branchId && x.PartId == part.Id, ct);
        if (row is null)
        {
            row = new BranchStock { BranchId = branchId, PartId = part.Id, QuantityOnHand = 0 };
            db.BranchStocks.Add(row);
        }
        var next = row.QuantityOnHand + delta;
        if (next < 0) throw new InvalidOperationException($"Branch stock cannot go negative ({part.Name}).");
        row.QuantityOnHand = next;
        part.QuantityOnHand += delta;
        if (part.QuantityOnHand < 0) part.QuantityOnHand = 0;
    }

    /// <summary>Assigns any untracked part stock to the central branch (startup safety net).</summary>
    public static async Task EnsureBackfillAsync(AppDbContext db, CancellationToken ct = default)
    {
        var parts = await db.InventoryParts.Where(part => !db.BranchStocks.Any(stock => stock.PartId == part.Id)).ToListAsync(ct);
        if (parts.Count == 0) return;
        var central = await db.Branches.IgnoreQueryFilters().AsNoTracking()
            .OrderBy(x => x.CreatedAt).Select(x => new { x.TenantId, x.Id }).ToListAsync(ct);
        var byTenant = central.GroupBy(x => x.TenantId).ToDictionary(group => group.Key, group => group.First().Id);
        foreach (var part in parts)
        {
            if (!byTenant.TryGetValue(part.TenantId, out var branchId)) continue;
            db.BranchStocks.Add(new BranchStock { TenantId = part.TenantId, BranchId = branchId, PartId = part.Id, QuantityOnHand = part.QuantityOnHand });
        }
        await db.SaveChangesAsync(ct);
    }
}
