using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Queues a 24-hour reminder for confirmed appointments. E-mail and SMS are written to their
/// outboxes with a key tied to the appointment time, so a reminder is produced once per
/// appointment and a rescheduled time would get its own message.
/// </summary>
public sealed class AppointmentReminderWorker(IServiceScopeFactory scopes, ILogger<AppointmentReminderWorker> logger) : BackgroundService
{
    private static readonly TimeZoneInfo Istanbul = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try { await ProcessAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Appointment reminder pass failed."); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task ProcessAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        // Fetch the widest allowed window; each tenant's own lead time is applied below.
        var until = now.AddHours(72);
        var rows = await (from appointment in db.Appointments.IgnoreQueryFilters()
                          join customer in db.Customers.IgnoreQueryFilters() on appointment.CustomerId equals customer.Id
                          join vehicle in db.Vehicles on appointment.VehicleId equals vehicle.Id
                          where appointment.Status == "Scheduled"
                                && appointment.StartsAt > now && appointment.StartsAt <= until
                                && customer.AnonymizedAt == null
                                && ((customer.Email != null && customer.Email != "") || (customer.Phone != null && customer.Phone != ""))
                          orderby appointment.StartsAt
                          select new { appointment, customer, vehicle }).Take(200).ToListAsync(ct);
        if (rows.Count == 0) return;

        var tenantIds = rows.Select(x => x.appointment.TenantId).Distinct().ToList();
        var businesses = await db.Businesses.Where(x => tenantIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, ct);

        foreach (var row in rows)
        {
            businesses.TryGetValue(row.appointment.TenantId, out var business);
            var reminderHours = business?.AppointmentReminderHours ?? 24;
            if (row.appointment.StartsAt > now.AddHours(reminderHours)) continue;
            var shopName = string.IsNullOrWhiteSpace(business?.Name) ? "Servisiniz" : business!.Name;
            var phone = business?.Phone;
            var localStartsAt = TimeZoneInfo.ConvertTime(row.appointment.StartsAt, Istanbul);
            var values = new Dictionary<string, string?>
            {
                ["shop"] = shopName,
                ["customer"] = string.IsNullOrWhiteSpace(row.customer.CompanyName) ? $"{row.customer.FirstName} {row.customer.LastName}".Trim() : row.customer.CompanyName,
                ["plate"] = row.vehicle.Plate,
                ["date"] = localStartsAt.ToString("dd.MM.yyyy"),
                ["time"] = localStartsAt.ToString("HH:mm"),
                ["reason"] = row.appointment.Reason ?? "Servis randevusu",
                ["phone"] = string.IsNullOrWhiteSpace(phone) ? shopName : phone,
                ["phoneLine"] = string.IsNullOrWhiteSpace(phone) ? "" : $" Telefon: {phone}"
            };
            var keyBase = $"appointment-reminder:{row.appointment.Id}:{row.appointment.StartsAt.UtcDateTime:yyyyMMddHHmm}";
            if (business?.AppointmentReminderEmail != false && row.customer.NotifyEmail && !string.IsNullOrWhiteSpace(row.customer.Email))
            {
                var emailKey = $"{keyBase}:email";
                if (!await db.EmailOutbox.IgnoreQueryFilters().AnyAsync(x => x.TenantId == row.appointment.TenantId && x.IdempotencyKey == emailKey, ct))
                    db.EmailOutbox.Add(new EmailOutbox
                    {
                        TenantId = row.appointment.TenantId,
                        To = row.customer.Email!,
                        IdempotencyKey = emailKey,
                        Subject = NotificationTemplates.Render(NotificationTemplates.AppointmentEmailSubject, values),
                        Body = NotificationTemplates.Render(NotificationTemplates.AppointmentEmailBody, values)
                    });
            }
            if (business?.AppointmentReminderSms != false && row.customer.NotifySms && !string.IsNullOrWhiteSpace(row.customer.Phone))
            {
                var smsKey = $"{keyBase}:sms";
                if (!await db.SmsOutbox.IgnoreQueryFilters().AnyAsync(x => x.TenantId == row.appointment.TenantId && x.IdempotencyKey == smsKey, ct))
                    db.SmsOutbox.Add(new SmsOutbox
                    {
                        TenantId = row.appointment.TenantId,
                        To = row.customer.Phone!,
                        IdempotencyKey = smsKey,
                        Body = NotificationTemplates.Render(NotificationTemplates.AppointmentSms, values)
                    });
            }
        }

        await db.SaveChangesAsync(ct);
        logger.LogInformation("Appointment reminder pass checked {Count} appointments.", rows.Count);
    }
}
