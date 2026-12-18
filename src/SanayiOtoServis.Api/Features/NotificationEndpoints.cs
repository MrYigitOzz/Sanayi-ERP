using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Notification log (e-mail + SMS outboxes) and the per-tenant reminder policy used by the
/// background workers. Messages are never edited here; only failed deliveries can be retried.
/// </summary>
public static class NotificationEndpoints
{
    private static readonly string[] Statuses = ["Queued", "Sent", "Failed"];

    public static void MapNotificationEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("/notifications").RequireAuthorization("Shop");

        shop.MapGet("", async (string? channel, string? status, int? take, AppDbContext db) =>
        {
            var limit = Math.Clamp(take ?? 100, 10, 200);
            var wantEmail = string.IsNullOrWhiteSpace(channel) || channel == "email";
            var wantSms = string.IsNullOrWhiteSpace(channel) || channel == "sms";
            if (!wantEmail && !wantSms) return Results.BadRequest(new { message = "Kanal e-posta veya SMS olmalı." });
            if (!string.IsNullOrWhiteSpace(status) && !Statuses.Contains(status, StringComparer.OrdinalIgnoreCase))
                return Results.BadRequest(new { message = "Durum Kuyrukta, Gönderildi veya Başarısız olabilir." });

            var emailQuery = db.EmailOutbox.AsNoTracking();
            var smsQuery = db.SmsOutbox.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(status))
            {
                emailQuery = emailQuery.Where(x => x.Status == status);
                smsQuery = smsQuery.Where(x => x.Status == status);
            }
            var emails = new List<EmailOutbox>();
            var sms = new List<SmsOutbox>();
            if (wantEmail) emails = await emailQuery.OrderByDescending(x => x.CreatedAt).Take(limit).ToListAsync();
            if (wantSms) sms = await smsQuery.OrderByDescending(x => x.CreatedAt).Take(limit).ToListAsync();
            var rows = emails.Select(x => new NotificationDto(x.Id, "email", x.To, x.Subject, x.Body, x.Status, x.Attempts, x.LastError, x.CreatedAt, x.SentAt, x.NextAttemptAt))
                .Concat(sms.Select(x => new NotificationDto(x.Id, "sms", x.To, null, x.Body, x.Status, x.Attempts, x.LastError, x.CreatedAt, x.SentAt, x.NextAttemptAt)))
                .OrderByDescending(x => x.CreatedAt)
                .Take(limit)
                .ToList();
            return Results.Ok(rows);
        }).RequireAuthorization("Manager");

        shop.MapPost("/{channel}/{id:guid}/retry", async (string channel, Guid id, AppDbContext db) =>
        {
            if (channel == "email")
            {
                var item = await db.EmailOutbox.SingleOrDefaultAsync(x => x.Id == id);
                if (item is null) return Results.NotFound();
                if (item.Status != "Failed") return Results.Conflict(new { message = "Yalnızca başarısız iletiler yeniden denenebilir." });
                item.Status = "Queued"; item.Attempts = 0; item.NextAttemptAt = null; item.LastError = null;
            }
            else if (channel == "sms")
            {
                var item = await db.SmsOutbox.SingleOrDefaultAsync(x => x.Id == id);
                if (item is null) return Results.NotFound();
                if (item.Status != "Failed") return Results.Conflict(new { message = "Yalnızca başarısız iletiler yeniden denenebilir." });
                item.Status = "Queued"; item.Attempts = 0; item.NextAttemptAt = null; item.LastError = null;
            }
            else return Results.BadRequest(new { message = "Kanal e-posta veya SMS olmalı." });
            await db.SaveChangesAsync();
            return Results.Ok(new { id, status = "Queued" });
        }).RequireAuthorization("Manager");

        shop.MapGet("/settings", async (AppDbContext db, TenantScope scope) =>
        {
            var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == scope.TenantId);
            return business is null ? Results.NotFound() : Results.Ok(ToSettings(business));
        }).RequireAuthorization("Manager");

        shop.MapPut("/settings", async (ReminderSettingsRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (request.MaintenanceLeadDays is < 0 or > 90 || request.MaintenanceLeadKm is < 0 or > 10_000 || request.AppointmentHours is < 1 or > 72)
                return Results.BadRequest(new { message = "Bakım için gün 0–90, kilometre 0–10.000; randevu için saat 1–72 arasında olmalı." });
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == scope.TenantId);
            if (business is null) return Results.NotFound();
            business.MaintenanceReminderLeadDays = request.MaintenanceLeadDays;
            business.MaintenanceReminderLeadKm = request.MaintenanceLeadKm;
            business.AppointmentReminderHours = request.AppointmentHours;
            business.MaintenanceReminderEmail = request.MaintenanceEmail;
            business.MaintenanceReminderSms = request.MaintenanceSms;
            business.AppointmentReminderEmail = request.AppointmentEmail;
            business.AppointmentReminderSms = request.AppointmentSms;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Business", EntityId = business.Id,
                FieldName = "ReminderSettings",
                AfterValue = $"{request.MaintenanceLeadDays} gün / {request.MaintenanceLeadKm} km · randevu {request.AppointmentHours} saat · e-posta {request.MaintenanceEmail || request.AppointmentEmail}, SMS {request.MaintenanceSms || request.AppointmentSms}",
                Reason = "Hatırlatma ayarları güncellendi."
            });
            await db.SaveChangesAsync();
            return Results.Ok(ToSettings(business));
        }).RequireAuthorization("Manager");
    }

    private static ReminderSettingsDto ToSettings(Business business) =>
        new(business.MaintenanceReminderLeadDays, business.MaintenanceReminderLeadKm, business.AppointmentReminderHours,
            business.MaintenanceReminderEmail, business.MaintenanceReminderSms, business.AppointmentReminderEmail, business.AppointmentReminderSms);
}

public sealed record NotificationDto(Guid Id, string Channel, string To, string? Subject, string Body, string Status, int Attempts, string? LastError, DateTimeOffset CreatedAt, DateTimeOffset? SentAt, DateTimeOffset? NextAttemptAt);
public sealed record ReminderSettingsRequest(int MaintenanceLeadDays, int MaintenanceLeadKm, int AppointmentHours, bool MaintenanceEmail, bool MaintenanceSms, bool AppointmentEmail, bool AppointmentSms);
public sealed record ReminderSettingsDto(int MaintenanceLeadDays, int MaintenanceLeadKm, int AppointmentHours, bool MaintenanceEmail, bool MaintenanceSms, bool AppointmentEmail, bool AppointmentSms);
