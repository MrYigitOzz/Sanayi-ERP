using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Work order numbers are tenant-wide, not branch-wide: the unique index is
/// (TenantId, Number) and the branch query filter must not shrink the counter.
/// </summary>
public static class WorkOrderNumbering
{
    public static async Task<string> NextAsync(AppDbContext db, Guid? tenantId, CancellationToken ct = default)
    {
        var count = await db.WorkOrders.IgnoreQueryFilters().CountAsync(x => x.TenantId == tenantId, ct);
        return $"IS-{DateTime.UtcNow:yyMMdd}-{count + 1:0000}";
    }
}
