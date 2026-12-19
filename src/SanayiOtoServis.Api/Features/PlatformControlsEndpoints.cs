using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Platform controls: per-tenant feature overrides on top of the plan, and the global
/// maintenance switch. Both are audited and take effect immediately.
/// </summary>
public static class PlatformControlsEndpoints
{
    public static void MapPlatformControlsEndpoints(this RouteGroupBuilder api)
    {
        var platform = api.MapGroup("/platform").RequireAuthorization("PlatformOwner");

        platform.MapGet("/businesses/{businessId:guid}/features", async (Guid businessId, AppDbContext db) =>
        {
            var subscription = await db.Subscriptions.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == businessId).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var overrides = (await db.TenantFeatureOverrides.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == businessId).ToListAsync())
                .ToDictionary(x => x.FeatureCode, StringComparer.OrdinalIgnoreCase);
            var planCode = subscription?.PlanCode ?? SubscriptionPlans.All[0].Code;
            var planFeatures = SubscriptionPlans.FeaturesFor(planCode);
            return Results.Ok(new
            {
                planCode,
                planName = SubscriptionPlans.NameOf(planCode),
                features = SubscriptionPlans.KnownFeatures.Select(code =>
                {
                    overrides.TryGetValue(code, out var row);
                    var planEnabled = planFeatures.Contains(code, StringComparer.OrdinalIgnoreCase);
                    return new
                    {
                        code,
                        planEnabled,
                        isOverride = row is not null,
                        enabled = row?.IsEnabled,
                        effective = row?.IsEnabled ?? planEnabled,
                        updatedAt = row?.UpdatedAt,
                        note = row?.Note
                    };
                }).ToList()
            });
        });

        platform.MapPut("/businesses/{businessId:guid}/features", async (Guid businessId, FeatureOverrideRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            if (!await db.Businesses.AnyAsync(x => x.Id == businessId)) return Results.NotFound();
            var items = request.Overrides ?? [];
            if (items.Any(x => !SubscriptionPlans.KnownFeatures.Contains(x.FeatureCode, StringComparer.OrdinalIgnoreCase)))
                return Results.BadRequest(new { message = "Bilinmeyen bir özellik gönderildi." });
            if (items.Any(x => (x.Note?.Trim().Length ?? 0) > 300))
                return Results.BadRequest(new { message = "Not en fazla 300 karakter olabilir." });

            var existing = (await db.TenantFeatureOverrides.IgnoreQueryFilters().Where(x => x.TenantId == businessId).ToListAsync())
                .ToDictionary(x => x.FeatureCode, StringComparer.OrdinalIgnoreCase);
            var changes = new List<string>();
            foreach (var item in items)
            {
                var code = SubscriptionPlans.KnownFeatures.First(x => string.Equals(x, item.FeatureCode, StringComparison.OrdinalIgnoreCase));
                existing.TryGetValue(code, out var row);
                if (item.IsEnabled is null)
                {
                    if (row is not null) { db.TenantFeatureOverrides.Remove(row); changes.Add($"{code}: plana döndü"); }
                    continue;
                }
                if (row is null)
                {
                    db.TenantFeatureOverrides.Add(new TenantFeatureOverride
                    {
                        TenantId = businessId, FeatureCode = code, IsEnabled = item.IsEnabled.Value,
                        Note = item.Note?.Trim(), CreatedByUserId = UserId(actor)
                    });
                    changes.Add($"{code}: {(item.IsEnabled.Value ? "açık" : "kapalı")}");
                }
                else if (row.IsEnabled != item.IsEnabled.Value || row.Note != item.Note?.Trim())
                {
                    row.IsEnabled = item.IsEnabled.Value;
                    row.Note = item.Note?.Trim();
                    row.UpdatedAt = DateTimeOffset.UtcNow;
                    changes.Add($"{code}: {(item.IsEnabled.Value ? "açık" : "kapalı")}");
                }
            }
            if (changes.Count > 0)
            {
                db.AuditEvents.Add(new AuditEvent
                {
                    TenantId = businessId, UserId = UserId(actor), EntityType = "Business", EntityId = businessId,
                    FieldName = "FeatureOverrides", AfterValue = string.Join(", ", changes),
                    Reason = string.IsNullOrWhiteSpace(request.Reason) ? "Platform sahibi özellik bayraklarını güncelledi." : request.Reason.Trim()
                });
                await db.SaveChangesAsync();
            }
            return Results.Ok(new { updated = changes.Count });
        });

        platform.MapGet("/maintenance", (MaintenanceState state) => Results.Ok(new
        {
            enabled = state.Enabled,
            message = state.Message,
            startsAt = state.StartsAt,
            endsAt = state.EndsAt,
            activeNow = state.IsActiveAt(DateTimeOffset.UtcNow)
        }));

        platform.MapGet("/maintenance/history", async (AppDbContext db) =>
        {
            var rows = await db.AuditEvents.AsNoTracking().Where(x => x.FieldName == "MaintenanceMode")
                .OrderByDescending(x => x.ChangedAt).Take(50).ToListAsync();
            var userIds = rows.Where(x => x.UserId.HasValue).Select(x => x.UserId!.Value).Distinct().ToList();
            var names = await db.Users.AsNoTracking().Where(x => userIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.DisplayName);
            return Results.Ok(rows.Select(x => new
            {
                x.Id,
                enabled = string.Equals(x.AfterValue, "açık", StringComparison.OrdinalIgnoreCase),
                x.Reason,
                x.ChangedAt,
                userName = x.UserId is Guid id ? names.GetValueOrDefault(id) : null
            }));
        });

        platform.MapPut("/maintenance", async (MaintenanceRequest request, AppDbContext db, MaintenanceState state, ClaimsPrincipal actor) =>
        {
            var message = request.Message?.Trim();
            if ((message?.Length ?? 0) > 300) return Results.BadRequest(new { message = "Bakım mesajı en fazla 300 karakter olabilir." });
            if (request.Enabled && string.IsNullOrWhiteSpace(message))
                return Results.BadRequest(new { message = "Bakım modu açıkken kullanıcıya gösterilecek bir mesaj girin." });
            if (request.StartsAt is DateTimeOffset starts && request.EndsAt is DateTimeOffset ends && ends <= starts)
                return Results.BadRequest(new { message = "Bitiş zamanı başlangıçtan sonra olmalı." });
            if (request.Enabled && request.EndsAt is DateTimeOffset pastEnd && pastEnd <= DateTimeOffset.UtcNow)
                return Results.BadRequest(new { message = "Bitiş zamanı geçmişte olamaz." });
            var rows = (await db.PlatformSettings.Where(x => x.Key.StartsWith("maintenance.")).ToListAsync()).ToDictionary(x => x.Key);
            void Set(string key, string value)
            {
                if (rows.TryGetValue(key, out var row)) { row.Value = value; row.UpdatedAt = DateTimeOffset.UtcNow; row.UpdatedByUserId = UserId(actor); }
                else db.PlatformSettings.Add(new PlatformSetting { Key = key, Value = value, UpdatedByUserId = UserId(actor) });
            }
            Set("maintenance.enabled", request.Enabled ? "true" : "false");
            Set("maintenance.message", message ?? "");
            Set("maintenance.startsAt", request.StartsAt?.ToString("o") ?? "");
            Set("maintenance.endsAt", request.EndsAt?.ToString("o") ?? "");
            var schedule = request.StartsAt is null && request.EndsAt is null
                ? ""
                : $" · {(request.StartsAt is DateTimeOffset s ? s.ToLocalTime().ToString("dd.MM.yyyy HH:mm") : "hemen")}–{(request.EndsAt is DateTimeOffset e ? e.ToLocalTime().ToString("dd.MM.yyyy HH:mm") : "süresiz")}";
            db.AuditEvents.Add(new AuditEvent
            {
                UserId = UserId(actor), EntityType = "Platform", EntityId = Guid.Empty, FieldName = "MaintenanceMode",
                AfterValue = (request.Enabled ? "açık" : "kapalı") + schedule,
                Reason = string.IsNullOrWhiteSpace(message) ? "Bakım modu değiştirildi." : $"Bakım modu: {message}"
            });
            await db.SaveChangesAsync();
            state.Apply(request.Enabled, message, request.StartsAt, request.EndsAt);
            return Results.Ok(new { enabled = request.Enabled, message, startsAt = request.StartsAt, endsAt = request.EndsAt, activeNow = state.IsActiveAt(DateTimeOffset.UtcNow) });
        });
    }

    private static Guid UserId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
}

public sealed record FeatureOverrideItem(string FeatureCode, bool? IsEnabled, string? Note = null);
public sealed record FeatureOverrideRequest(List<FeatureOverrideItem>? Overrides, string? Reason = null);
public sealed record MaintenanceRequest(bool Enabled, string? Message, DateTimeOffset? StartsAt = null, DateTimeOffset? EndsAt = null);
