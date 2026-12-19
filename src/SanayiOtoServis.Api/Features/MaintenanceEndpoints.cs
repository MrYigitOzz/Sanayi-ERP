using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Pure rules shared by the reminder worker, the follow-up list endpoint and the tests.
/// A follow-up is "due" when its date has arrived or the vehicle has reached the recorded
/// mileage; it becomes "due soon" inside the lead window so the shop can plan ahead.
/// </summary>
public static class MaintenanceReminderRules
{
    public const int ReminderLeadDays = 7;
    public const int MileageLeadKm = 500;

    public static bool IsDue(DateTimeOffset? dueAt, int? dueAtMileage, int? latestMileage, DateTimeOffset now, int leadDays = ReminderLeadDays, int mileageLeadKm = MileageLeadKm)
    {
        if (dueAt is DateTimeOffset date && date <= now.AddDays(leadDays)) return true;
        if (dueAtMileage is int dueKm && latestMileage is int latest && latest >= dueKm - mileageLeadKm) return true;
        return false;
    }

    public static string StatusOf(DateTimeOffset? dueAt, int? dueAtMileage, int? latestMileage, DateTimeOffset now, int leadDays = ReminderLeadDays, int mileageLeadKm = MileageLeadKm)
    {
        if (dueAt is DateTimeOffset date && date <= now) return "Due";
        if (dueAtMileage is int dueKm && latestMileage is int latest && latest >= dueKm) return "Due";
        if (IsDue(dueAt, dueAtMileage, latestMileage, now, leadDays, mileageLeadKm)) return "DueSoon";
        return "Scheduled";
    }

    public static int SortRank(string status) => status switch { "Due" => 0, "DueSoon" => 1, _ => 2 };

    /// <summary>Uses the highest known value so an older order entry never lowers the vehicle's mileage.</summary>
    public static int? LatestMileage(IReadOnlyDictionary<Guid, int> readings, Guid vehicleId, int? orderMileage)
    {
        var hasReading = readings.TryGetValue(vehicleId, out var reading);
        if (!hasReading && orderMileage is null) return null;
        return Math.Max(hasReading ? reading : 0, orderMileage ?? 0);
    }
}

public static class MaintenanceEndpoints
{
    public static void MapMaintenanceEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("/maintenance").RequireAuthorization("Shop");

        // The dashboard uses this list to show vehicles whose next service is close.
        shop.MapGet("/follow-ups", async (AppDbContext db, TenantScope scope) =>
        {
            var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == scope.TenantId);
            var leadDays = business?.MaintenanceReminderLeadDays ?? MaintenanceReminderRules.ReminderLeadDays;
            var leadKm = business?.MaintenanceReminderLeadKm ?? MaintenanceReminderRules.MileageLeadKm;
            var rows = await (from activity in db.WorkOrderActivities.AsNoTracking()
                              join order in db.WorkOrders.AsNoTracking() on activity.WorkOrderId equals order.Id
                              join customer in db.Customers.AsNoTracking() on order.CustomerId equals customer.Id
                              join vehicle in db.Vehicles.AsNoTracking() on order.VehicleId equals vehicle.Id
                              where activity.Type == "FollowUp"
                                    && (activity.DueAt != null || activity.DueAtMileage != null)
                                    && order.Status != WorkOrderStatus.Cancelled
                              orderby activity.CreatedAt descending
                              select new
                              {
                                  activity.Id,
                                  activity.WorkOrderId,
                                  activity.Summary,
                                  activity.DueAt,
                                  activity.DueAtMileage,
                                  activity.CreatedAt,
                                  activity.ReminderQueuedAt,
                                  OrderNumber = order.Number,
                                  OrderMileage = order.Mileage,
                                  customer.FirstName,
                                  customer.LastName,
                                  customer.CompanyName,
                                  customer.Email,
                                  customer.AnonymizedAt,
                                  VehicleId = vehicle.Id,
                                  vehicle.Plate,
                                  vehicle.Make,
                                  vehicle.Model
                              }).Take(500).ToListAsync();

            // A newer follow-up for the same vehicle supersedes older ones, so the list and the
            // reminder worker only consider the latest record per vehicle.
            var latestPerVehicle = rows.GroupBy(x => x.VehicleId).Select(group => group.First()).ToList();

            var vehicleIds = latestPerVehicle.Select(x => x.VehicleId).Distinct().ToList();
            var readings = vehicleIds.Count == 0
                ? new Dictionary<Guid, int>()
                : await db.VehicleMileageReadings.AsNoTracking()
                    .Where(x => vehicleIds.Contains(x.VehicleId))
                    .GroupBy(x => x.VehicleId)
                    .Select(group => new { VehicleId = group.Key, Mileage = group.Max(x => x.Mileage) })
                    .ToDictionaryAsync(x => x.VehicleId, x => x.Mileage);

            var now = DateTimeOffset.UtcNow;
            var items = latestPerVehicle.Select(row =>
                {
                    var latestMileage = MaintenanceReminderRules.LatestMileage(readings, row.VehicleId, row.OrderMileage);
                    var status = MaintenanceReminderRules.StatusOf(row.DueAt, row.DueAtMileage, latestMileage, now, leadDays, leadKm);
                    return new MaintenanceFollowUpDto(row.Id, row.WorkOrderId, row.OrderNumber, row.VehicleId, row.Plate, row.Make, row.Model,
                        string.IsNullOrWhiteSpace(row.CompanyName) ? $"{row.FirstName} {row.LastName}".Trim() : row.CompanyName!,
                        row.Email, row.AnonymizedAt is not null, row.Summary, row.DueAtMileage, row.DueAt, latestMileage,
                        status, row.ReminderQueuedAt, row.CreatedAt);
                })
                .OrderBy(x => MaintenanceReminderRules.SortRank(x.Status))
                .ThenBy(x => x.DueAt ?? DateTimeOffset.MaxValue)
                .ThenBy(x => x.DueAtMileage ?? int.MaxValue)
                .ToList();
            return Results.Ok(items);
        });
    }
}

public sealed record MaintenanceFollowUpDto(
    Guid ActivityId, Guid WorkOrderId, string WorkOrderNumber, Guid VehicleId, string Plate, string? Make, string? Model,
    string CustomerName, string? CustomerEmail, bool CustomerAnonymized, string Summary, int? DueAtMileage, DateTimeOffset? DueAt,
    int? LatestMileage, string Status, DateTimeOffset? ReminderQueuedAt, DateTimeOffset CreatedAt);

/// <summary>
/// Scans "next maintenance" follow-up entries and queues a customer e-mail when the date or
/// mileage is close. The outbox worker delivers the message when SMTP is configured; the
/// activity is marked so a follow-up is never reminded twice.
/// </summary>
public sealed class MaintenanceReminderWorker(IServiceScopeFactory scopes, IConfiguration configuration, ILogger<MaintenanceReminderWorker> logger) : BackgroundService
{
    private static readonly TimeZoneInfo Istanbul = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(6));
        do
        {
            try { await ProcessAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Maintenance reminder pass failed."); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task ProcessAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;

        var candidates = await (from activity in db.WorkOrderActivities.IgnoreQueryFilters()
                                join order in db.WorkOrders.IgnoreQueryFilters() on activity.WorkOrderId equals order.Id
                                join customer in db.Customers.IgnoreQueryFilters() on order.CustomerId equals customer.Id
                                join vehicle in db.Vehicles on order.VehicleId equals vehicle.Id
                                where activity.Type == "FollowUp"
                                      && activity.ReminderQueuedAt == null
                                      && (activity.DueAt != null || activity.DueAtMileage != null)
                                      && order.Status != WorkOrderStatus.Cancelled
                                      && customer.AnonymizedAt == null
                                      && customer.Email != null && customer.Email != ""
                                orderby activity.CreatedAt descending
                                select new
                                {
                                    activity, order, customer, vehicle,
                                    CustomerName = string.IsNullOrWhiteSpace(customer.CompanyName) ? (customer.FirstName + " " + customer.LastName).Trim() : customer.CompanyName!
                                }).Take(500).ToListAsync(ct);
        if (candidates.Count == 0) return;

        // Only the newest follow-up per vehicle is active; a per-tenant cap keeps the first
        // deployment from e-mailing an entire backlog in one pass. The vehicle is global, so the
        // group key includes the tenant to keep one shop from suppressing another's reminder.
        var latestPerVehicle = candidates.GroupBy(x => new { x.activity.TenantId, x.vehicle.Id }).Select(group => group.First());
        var toProcess = latestPerVehicle.GroupBy(x => x.activity.TenantId).SelectMany(group => group.Take(20)).ToList();
        if (toProcess.Count == 0) return;

        var vehicleIds = toProcess.Select(x => x.vehicle.Id).Distinct().ToList();
        var readings = await db.VehicleMileageReadings.IgnoreQueryFilters()
            .Where(x => vehicleIds.Contains(x.VehicleId))
            .GroupBy(x => x.VehicleId)
            .Select(group => new { VehicleId = group.Key, Mileage = group.Max(x => x.Mileage) })
            .ToDictionaryAsync(x => x.VehicleId, x => x.Mileage, ct);

        var tenantIds = toProcess.Select(x => x.activity.TenantId).Distinct().ToList();
        var businesses = await db.Businesses.Where(x => tenantIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, ct);
        var origin = (configuration["CLIENT_ORIGIN"] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault();

        foreach (var row in toProcess)
        {
            businesses.TryGetValue(row.activity.TenantId, out var business);
            var leadDays = business?.MaintenanceReminderLeadDays ?? MaintenanceReminderRules.ReminderLeadDays;
            var leadKm = business?.MaintenanceReminderLeadKm ?? MaintenanceReminderRules.MileageLeadKm;
            var latest = MaintenanceReminderRules.LatestMileage(readings, row.vehicle.Id, row.order.Mileage);
            if (!MaintenanceReminderRules.IsDue(row.activity.DueAt, row.activity.DueAtMileage, latest, now, leadDays, leadKm)) continue;
            var emailEnabled = business?.MaintenanceReminderEmail != false && row.customer.NotifyEmail;
            var smsEnabled = business?.MaintenanceReminderSms != false && row.customer.NotifySms && !string.IsNullOrWhiteSpace(row.customer.Phone);
            if (!emailEnabled && !smsEnabled) continue;

            var key = $"maintenance-reminder:{row.activity.Id}";
            var alreadyQueued = emailEnabled && await db.EmailOutbox.IgnoreQueryFilters()
                .AnyAsync(x => x.TenantId == row.activity.TenantId && x.IdempotencyKey == key, ct);
            var dueParts = new List<string>();
            if (row.activity.DueAt is DateTimeOffset dueAt) dueParts.Add($"tarih: {TimeZoneInfo.ConvertTime(dueAt, Istanbul):dd.MM.yyyy}");
            if (row.activity.DueAtMileage is int dueKm) dueParts.Add($"kilometre: {dueKm:N0} km{(latest is int current ? $" (son kayıt: {current:N0} km)" : "")}");
            var shopName = string.IsNullOrWhiteSpace(business?.Name) ? "Servisiniz" : business!.Name;
            var phone = business?.Phone;
            var values = new Dictionary<string, string?>
            {
                ["shop"] = shopName,
                ["customer"] = row.CustomerName,
                ["plate"] = row.vehicle.Plate,
                ["summary"] = row.activity.Summary,
                ["due"] = string.Join(" · ", dueParts),
                ["phone"] = string.IsNullOrWhiteSpace(phone) ? shopName : phone,
                ["phoneLine"] = string.IsNullOrWhiteSpace(phone) ? "" : $" Telefon: {phone}",
                ["portalLine"] = string.IsNullOrWhiteSpace(origin) ? "" : $"Portal: {origin}"
            };
            if (emailEnabled && !alreadyQueued)
            {
                db.EmailOutbox.Add(new EmailOutbox
                {
                    TenantId = row.activity.TenantId,
                    To = row.customer.Email!,
                    IdempotencyKey = key,
                    Subject = NotificationTemplates.Render(NotificationTemplates.MaintenanceEmailSubject, values),
                    Body = NotificationTemplates.Render(NotificationTemplates.MaintenanceEmailBody, values)
                });
            }
            if (smsEnabled)
            {
                var smsKey = $"maintenance-sms:{row.activity.Id}";
                if (!await db.SmsOutbox.IgnoreQueryFilters().AnyAsync(x => x.TenantId == row.activity.TenantId && x.IdempotencyKey == smsKey, ct))
                    db.SmsOutbox.Add(new SmsOutbox
                    {
                        TenantId = row.activity.TenantId,
                        To = row.customer.Phone!,
                        IdempotencyKey = smsKey,
                        Body = NotificationTemplates.Render(NotificationTemplates.MaintenanceSms, values)
                    });
            }
            row.activity.ReminderQueuedAt = now;
        }

        await db.SaveChangesAsync(ct);
        logger.LogInformation("Maintenance reminder pass checked {Count} follow-ups.", toProcess.Count);
    }
}
