using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Support requests from shops to the platform team. Enterprise (prioritySupport)
/// tenants get high priority; the platform console answers and resolves them.
/// </summary>
public static class SupportEndpoints
{
    private static readonly string[] Statuses = ["Open", "InProgress", "Resolved"];

    public static void MapSupportEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("/support").RequireAuthorization("Shop");

        shop.MapGet("/tickets", async (AppDbContext db) =>
        {
            var rows = await db.SupportTickets.AsNoTracking().OrderByDescending(x => x.CreatedAt).Take(100).ToListAsync();
            var names = await UserNamesAsync(db, rows.SelectMany(x => new[] { x.CreatedByUserId, x.RespondedByUserId }));
            return Results.Ok(rows.Select(x => ToDto(x, names, null)));
        });

        shop.MapPost("/tickets", async (SupportTicketRequest request, AppDbContext db, TenantScope scope, RealtimeStream stream) =>
        {
            var subject = request.Subject?.Trim();
            var message = request.Message?.Trim();
            if (string.IsNullOrWhiteSpace(subject) || subject.Length > 160) return Results.BadRequest(new { message = "Konu 1–160 karakter olmalıdır." });
            if (string.IsNullOrWhiteSpace(message) || message.Length > 4000) return Results.BadRequest(new { message = "Mesaj 1–4000 karakter olmalıdır." });
            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var priority = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.PrioritySupport) ? "High" : "Normal";
            var ticket = new SupportTicket { Subject = subject, Message = message, Priority = priority };
            db.SupportTickets.Add(ticket);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "SupportTicket", EntityId = ticket.Id,
                FieldName = "Created", AfterValue = $"{subject} · {priority}", Reason = "Destek talebi oluşturuldu."
            });
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("support", TenantId: scope.TenantId, Platform: true));
            var names = await UserNamesAsync(db, [ticket.CreatedByUserId]);
            return Results.Created($"/api/v1/support/tickets/{ticket.Id}", ToDto(ticket, names, null));
        });

        var platform = api.MapGroup("/platform/support-tickets").RequireAuthorization("PlatformOwner");

        platform.MapGet("", async (string? status, AppDbContext db) =>
        {
            var query = db.SupportTickets.IgnoreQueryFilters().AsNoTracking();
            var normalized = Statuses.FirstOrDefault(x => string.Equals(x, status, StringComparison.OrdinalIgnoreCase));
            if (normalized is not null) query = query.Where(x => x.Status == normalized);
            var rows = await query.OrderByDescending(x => x.Priority == "High").ThenByDescending(x => x.CreatedAt).Take(200).ToListAsync();
            var tenantIds = rows.Select(x => x.TenantId).Distinct().ToList();
            var tenants = await db.Businesses.AsNoTracking().Where(x => tenantIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var names = await UserNamesAsync(db, rows.SelectMany(x => new[] { x.CreatedByUserId, x.RespondedByUserId }));
            return Results.Ok(rows.Select(x => ToDto(x, names, tenants.GetValueOrDefault(x.TenantId))));
        });

        platform.MapPut("/{id:guid}", async (Guid id, SupportTicketUpdateRequest request, AppDbContext db, ClaimsPrincipal actor, RealtimeStream stream) =>
        {
            var ticket = await db.SupportTickets.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id);
            if (ticket is null) return Results.NotFound();
            var status = Statuses.FirstOrDefault(x => string.Equals(x, request.Status, StringComparison.OrdinalIgnoreCase));
            if (status is null) return Results.BadRequest(new { message = "Durum Open, InProgress veya Resolved olmalı." });
            if ((request.Response?.Trim().Length ?? 0) > 4000) return Results.BadRequest(new { message = "Yanıt en fazla 4000 karakter olabilir." });
            var actorId = UserId(actor);
            var before = $"{ticket.Status} · yanıt {(ticket.Response is null ? "yok" : "var")}";
            ticket.Status = status;
            if (status == "Resolved" && ticket.ResolvedAt is null) ticket.ResolvedAt = DateTimeOffset.UtcNow;
            else if (status != "Resolved") ticket.ResolvedAt = null;
            if (!string.IsNullOrWhiteSpace(request.Response))
            {
                ticket.Response = request.Response.Trim();
                ticket.RespondedAt = DateTimeOffset.UtcNow;
                ticket.RespondedByUserId = actorId;
            }
            ticket.UpdatedAt = DateTimeOffset.UtcNow;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = ticket.TenantId, UserId = actorId, EntityType = "SupportTicket", EntityId = ticket.Id,
                FieldName = "Updated", BeforeValue = before,
                AfterValue = $"{ticket.Status} · yanıt {(ticket.Response is null ? "yok" : "var")}",
                Reason = "Platform destek talebini güncelledi."
            });
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("support", TenantId: ticket.TenantId, Platform: true));
            return Results.Ok(new { ticket.Id, ticket.Status, ticket.Response, ticket.RespondedAt, ticket.ResolvedAt });
        });
    }

    private static async Task<Dictionary<Guid, string>> UserNamesAsync(AppDbContext db, IEnumerable<Guid?> ids)
    {
        var list = ids.Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToList();
        if (list.Count == 0) return new Dictionary<Guid, string>();
        return await db.Users.AsNoTracking().Where(x => list.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => $"{x.FirstName} {x.LastName}".Trim());
    }

    private static SupportTicketDto ToDto(SupportTicket ticket, IReadOnlyDictionary<Guid, string> names, string? tenantName) =>
        new(ticket.Id, ticket.Subject, ticket.Message, ticket.Status, ticket.Priority, ticket.Response, ticket.RespondedAt,
            ticket.RespondedByUserId is Guid responded && names.TryGetValue(responded, out var respondedName) ? respondedName : null,
            ticket.CreatedAt, ticket.UpdatedAt, tenantName,
            ticket.CreatedByUserId is Guid created && names.TryGetValue(created, out var createdName) ? createdName : null,
            ticket.ResolvedAt);

    private static Guid UserId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
}

public sealed record SupportTicketRequest(string? Subject, string? Message);
public sealed record SupportTicketUpdateRequest(string? Status, string? Response);
public sealed record SupportTicketDto(Guid Id, string Subject, string Message, string Status, string Priority, string? Response,
    DateTimeOffset? RespondedAt, string? RespondedByName, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt,
    string? TenantName = null, string? CreatedByName = null, DateTimeOffset? ResolvedAt = null);
