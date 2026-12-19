using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// In-app announcements. Shops read the active ones targeted at them; the platform
/// console creates, edits and removes them. Targeting is optional (null = everyone).
/// </summary>
public static class AnnouncementEndpoints
{
    private static readonly string[] Levels = ["Info", "Warning", "Critical"];

    public static void MapAnnouncementEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/announcements", async (AppDbContext db, TenantScope scope) =>
        {
            var now = DateTimeOffset.UtcNow;
            var rows = await db.Announcements.AsNoTracking()
                .Where(x => x.IsActive && x.StartsAt <= now && (x.EndsAt == null || x.EndsAt >= now)
                    && (x.TenantId == null || x.TenantId == scope.TenantId))
                .OrderByDescending(x => x.CreatedAt)
                .Select(x => new { x.Id, x.Title, x.Body, x.Level, x.StartsAt, x.EndsAt, x.TenantId })
                .Take(20).ToListAsync();
            return Results.Ok(rows);
        }).RequireAuthorization("Shop");

        var platform = api.MapGroup("/platform/announcements").RequireAuthorization("PlatformOwner");

        platform.MapGet("", async (AppDbContext db) =>
        {
            var rows = await db.Announcements.AsNoTracking().OrderByDescending(x => x.CreatedAt).Take(100).ToListAsync();
            var tenantIds = rows.Where(x => x.TenantId.HasValue).Select(x => x.TenantId!.Value).Distinct().ToList();
            var names = await db.Businesses.AsNoTracking().Where(x => tenantIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            return Results.Ok(rows.Select(x => new AnnouncementDto(x.Id, x.Title, x.Body, x.Level, x.IsActive, x.StartsAt, x.EndsAt,
                x.TenantId, x.TenantId is Guid id ? names.GetValueOrDefault(id) : null, x.CreatedAt, x.UpdatedAt)));
        });

        platform.MapPost("", async (AnnouncementRequest request, AppDbContext db, RealtimeStream stream, ClaimsPrincipal actor) =>
        {
            var error = await ValidateAsync(request, db);
            if (error is not null) return Results.BadRequest(new { message = error });
            var announcement = new Announcement
            {
                Title = request.Title!.Trim(),
                Body = request.Body!.Trim(),
                Level = NormalizeLevel(request.Level),
                IsActive = request.IsActive ?? true,
                StartsAt = request.StartsAt ?? DateTimeOffset.UtcNow,
                EndsAt = request.EndsAt,
                TenantId = request.TenantId,
                CreatedByUserId = UserId(actor)
            };
            db.Announcements.Add(announcement);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = announcement.TenantId, UserId = UserId(actor), EntityType = "Announcement", EntityId = announcement.Id,
                FieldName = "Created", AfterValue = announcement.Title, Reason = "Platform duyurusu yayınlandı."
            });
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("announcement", All: true));
            return Results.Created($"/api/v1/platform/announcements/{announcement.Id}", announcement);
        });

        platform.MapPut("/{id:guid}", async (Guid id, AnnouncementRequest request, AppDbContext db, RealtimeStream stream, ClaimsPrincipal actor) =>
        {
            var announcement = await db.Announcements.SingleOrDefaultAsync(x => x.Id == id);
            if (announcement is null) return Results.NotFound();
            var error = await ValidateAsync(request, db);
            if (error is not null) return Results.BadRequest(new { message = error });
            var before = $"{announcement.Title} · {announcement.Level} · {(announcement.IsActive ? "aktif" : "kapalı")}";
            announcement.Title = request.Title!.Trim();
            announcement.Body = request.Body!.Trim();
            announcement.Level = NormalizeLevel(request.Level);
            announcement.IsActive = request.IsActive ?? announcement.IsActive;
            announcement.StartsAt = request.StartsAt ?? announcement.StartsAt;
            announcement.EndsAt = request.EndsAt;
            announcement.TenantId = request.TenantId;
            announcement.UpdatedAt = DateTimeOffset.UtcNow;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = announcement.TenantId, UserId = UserId(actor), EntityType = "Announcement", EntityId = announcement.Id,
                FieldName = "Updated", BeforeValue = before,
                AfterValue = $"{announcement.Title} · {announcement.Level} · {(announcement.IsActive ? "aktif" : "kapalı")}",
                Reason = "Platform duyurusu güncellendi."
            });
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("announcement", All: true));
            return Results.Ok(announcement);
        });

        platform.MapDelete("/{id:guid}", async (Guid id, AppDbContext db, RealtimeStream stream, ClaimsPrincipal actor) =>
        {
            var announcement = await db.Announcements.SingleOrDefaultAsync(x => x.Id == id);
            if (announcement is null) return Results.NotFound();
            db.Announcements.Remove(announcement);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = announcement.TenantId, UserId = UserId(actor), EntityType = "Announcement", EntityId = announcement.Id,
                FieldName = "Deleted", BeforeValue = announcement.Title, Reason = "Platform duyurusu silindi."
            });
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("announcement", All: true));
            return Results.NoContent();
        });
    }

    private static async Task<string?> ValidateAsync(AnnouncementRequest request, AppDbContext db)
    {
        if (string.IsNullOrWhiteSpace(request.Title) || request.Title.Trim().Length > 120) return "Başlık 1–120 karakter olmalıdır.";
        if (string.IsNullOrWhiteSpace(request.Body) || request.Body.Trim().Length > 1000) return "Duyuru metni 1–1000 karakter olmalıdır.";
        if (request.Level is not null && !Levels.Contains(request.Level, StringComparer.OrdinalIgnoreCase)) return "Düzey Info, Warning veya Critical olmalı.";
        if (request.TenantId is Guid tenantId && !await db.Businesses.AnyAsync(x => x.Id == tenantId)) return "Hedef işletme bulunamadı.";
        if (request.EndsAt is DateTimeOffset end && end <= (request.StartsAt ?? DateTimeOffset.UtcNow)) return "Bitiş zamanı başlangıçtan sonra olmalı.";
        return null;
    }

    private static string NormalizeLevel(string? level) =>
        level is not null && Levels.Contains(level, StringComparer.OrdinalIgnoreCase)
            ? Levels.First(x => string.Equals(x, level, StringComparison.OrdinalIgnoreCase))
            : "Info";

    private static Guid UserId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);


}

public sealed record AnnouncementRequest(string? Title, string? Body, string? Level, Guid? TenantId, DateTimeOffset? StartsAt, DateTimeOffset? EndsAt, bool? IsActive);
public sealed record AnnouncementDto(Guid Id, string Title, string Body, string Level, bool IsActive, DateTimeOffset StartsAt, DateTimeOffset? EndsAt, Guid? TenantId, string? TenantName, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);
