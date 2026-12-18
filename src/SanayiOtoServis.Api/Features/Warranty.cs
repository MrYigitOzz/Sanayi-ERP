using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Warranty rules: a delivered work order can carry a duration in months and a mileage limit.
/// A warranty stays active while neither limit is exceeded; a missing mileage reading only
/// means the mileage limit cannot be checked yet.
/// </summary>
public static class Warranty
{
    public static bool IsActive(DateTimeOffset? endsAt, int? kmLimit, int? startMileage, int? latestMileage, DateTimeOffset now) =>
        (endsAt is null || endsAt > now)
        && (kmLimit is null || startMileage is null || latestMileage is null || latestMileage - startMileage < kmLimit);

    /// <summary>
    /// Returns the warranty to show per vehicle (the active one, or the most recent expired one).
    /// Uses the current tenant scope, so call it from shop endpoints.
    /// </summary>
    public static async Task<Dictionary<Guid, VehicleWarrantyDto>> ForVehiclesAsync(AppDbContext db, IReadOnlyCollection<Guid> vehicleIds, DateTimeOffset now, CancellationToken ct = default)
    {
        if (vehicleIds.Count == 0) return new Dictionary<Guid, VehicleWarrantyDto>();
        var rows = await db.WorkOrders.AsNoTracking()
            .Where(x => vehicleIds.Contains(x.VehicleId) && x.DeliveredAt != null && (x.WarrantyEndsAt != null || x.WarrantyKmLimit != null))
            .Select(x => new { x.Id, x.Number, x.VehicleId, x.DeliveredAt, x.WarrantyEndsAt, x.WarrantyKmLimit, x.WarrantyStartMileage })
            .ToListAsync(ct);
        if (rows.Count == 0) return new Dictionary<Guid, VehicleWarrantyDto>();

        var latestMileages = await db.VehicleMileageReadings.AsNoTracking()
            .Where(x => vehicleIds.Contains(x.VehicleId))
            .GroupBy(x => x.VehicleId)
            .Select(group => new { VehicleId = group.Key, Mileage = group.Max(x => x.Mileage) })
            .ToDictionaryAsync(x => x.VehicleId, x => x.Mileage, ct);

        var result = new Dictionary<Guid, VehicleWarrantyDto>();
        foreach (var group in rows.GroupBy(x => x.VehicleId))
        {
            var latestMileage = latestMileages.TryGetValue(group.Key, out var mileage) ? mileage : (int?)null;
            var active = group.Where(x => IsActive(x.WarrantyEndsAt, x.WarrantyKmLimit, x.WarrantyStartMileage, latestMileage, now))
                .OrderByDescending(x => x.DeliveredAt ?? DateTimeOffset.MinValue).FirstOrDefault();
            var row = active ?? group.OrderByDescending(x => x.DeliveredAt ?? DateTimeOffset.MinValue).First();
            var isActive = active is not null;
            result[group.Key] = new VehicleWarrantyDto(row.Id, row.Number, row.DeliveredAt ?? DateTimeOffset.MinValue,
                row.WarrantyEndsAt, row.WarrantyKmLimit, row.WarrantyStartMileage, latestMileage, isActive,
                isActive && row.WarrantyEndsAt is DateTimeOffset endsAt ? Math.Max(0, (int)Math.Ceiling((endsAt - now).TotalDays)) : null,
                isActive && row.WarrantyKmLimit is int kmLimit && latestMileage is int current && row.WarrantyStartMileage is int start ? Math.Max(0, kmLimit - (current - start)) : null);
        }
        return result;
    }
}

public sealed record VehicleWarrantyDto(Guid WorkOrderId, string WorkOrderNumber, DateTimeOffset DeliveredAt, DateTimeOffset? EndsAt, int? KmLimit, int? StartMileage, int? LatestMileage, bool Active, int? RemainingDays, int? RemainingKm);
public sealed record OrderWarrantyDto(int? Months, int? KmLimit, DateTimeOffset? EndsAt);
public sealed record WarrantyUpdateRequest(int? Months, int? KmLimit);
