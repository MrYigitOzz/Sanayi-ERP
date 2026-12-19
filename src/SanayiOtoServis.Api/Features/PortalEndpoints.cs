using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class PortalEndpoints
{
    public static void MapPortalEndpoints(this RouteGroupBuilder api)
    {
        var portal = api.MapGroup("/portal").RequireAuthorization("Portal");

        portal.MapGet("/shops", async (string? q, AppDbContext db) =>
        {
            var businesses = db.Businesses.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q)) businesses = businesses.Where(x => x.Name.ToLower().Contains(q.Trim().ToLower()) || x.Slug.Contains(q.Trim().ToLower()) || x.City.ToLower().Contains(q.Trim().ToLower()) || x.District.ToLower().Contains(q.Trim().ToLower()));
            return Results.Ok(await businesses.OrderBy(x => x.Name).Take(50).Select(x => new { x.Id, x.Name, x.Slug, x.City, x.District, x.AddressLine }).ToListAsync());
        });

        portal.MapGet("/vehicles", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var vehicles = await (from o in db.VehicleOwnerships.AsNoTracking()
                                  join v in db.Vehicles.AsNoTracking() on o.VehicleId equals v.Id
                                  where o.UserId == userId && o.ValidTo == null
                                  orderby v.Plate
                                  select new { v.Id, v.Plate, v.Vin, v.Make, v.Model, v.ModelYear, o.ValidFrom, o.Nickname }).ToListAsync();
            return Results.Ok(vehicles);
        });

        portal.MapPatch("/vehicles/{vehicleId:guid}", async (Guid vehicleId, VehicleNicknameRequest request, ClaimsPrincipal user, AppDbContext db) =>
        {
            var nickname = string.IsNullOrWhiteSpace(request.Nickname) ? null : request.Nickname.Trim();
            if ((nickname?.Length ?? 0) > 60) return Results.BadRequest(new { message = "Takma ad en fazla 60 karakter olabilir." });
            var ownership = await db.VehicleOwnerships.SingleOrDefaultAsync(x => x.VehicleId == vehicleId && x.UserId == UserId(user) && x.ValidTo == null);
            if (ownership is null) return Results.NotFound();
            ownership.Nickname = nickname;
            await db.SaveChangesAsync();
            return Results.Ok(new { vehicleId, nickname });
        });

        portal.MapGet("/notification-preferences", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var records = await LinkedCustomerRecordsAsync(user, db);
            return Results.Ok(new
            {
                customerCount = records.Count,
                notifyEmail = records.Count == 0 || records.All(x => x.NotifyEmail),
                notifySms = records.Count == 0 || records.All(x => x.NotifySms)
            });
        });

        portal.MapPut("/notification-preferences", async (PortalNotificationPreferencesRequest request, ClaimsPrincipal user, AppDbContext db) =>
        {
            var records = await LinkedCustomerRecordsAsync(user, db);
            foreach (var customer in records) { customer.NotifyEmail = request.NotifyEmail; customer.NotifySms = request.NotifySms; }
            await db.SaveChangesAsync();
            return Results.Ok(new
            {
                customerCount = records.Count,
                notifyEmail = request.NotifyEmail,
                notifySms = request.NotifySms,
                message = records.Count == 0 ? "Hesabınıza bağlı müşteri kaydı bulunmadı; tercih kaydedilmedi." : "Bildirim tercihleriniz güncellendi."
            });
        });

        portal.MapGet("/work-orders", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var email = user.FindFirstValue(ClaimTypes.Email)!;
            var ownedIds = db.VehicleOwnerships.Where(x => x.UserId == userId && x.ValidTo == null).Select(x => x.VehicleId);
            var allowedLinks = db.CustomerVehicles.IgnoreQueryFilters().Where(cv => ownedIds.Contains(cv.VehicleId));
            var active = await (from w in db.WorkOrders.IgnoreQueryFilters().AsNoTracking()
                                join c in db.Customers.IgnoreQueryFilters().AsNoTracking() on new { w.TenantId, w.CustomerId } equals new { c.TenantId, CustomerId = c.Id }
                                join cv in allowedLinks on new { w.TenantId, w.CustomerId, w.VehicleId } equals new { cv.TenantId, cv.CustomerId, cv.VehicleId }
                                join v in db.Vehicles.AsNoTracking() on w.VehicleId equals v.Id
                                where c.Email != null && c.Email.ToLower() == email && w.Status != WorkOrderStatus.Cancelled
                                    && (w.Status != WorkOrderStatus.Delivered || (w.DeliveredAt ?? w.CompletedAt ?? w.OpenedAt) >= DateTimeOffset.UtcNow.AddDays(-90))
                                orderby w.OpenedAt descending
                                select new { w.Id, w.TenantId, w.Number, vehicleId = v.Id, plate = v.Plate, w.Status, w.Mileage, w.CustomerComplaint, w.OpenedAt, w.CompletedAt, w.DeliveredAt }).Take(30).ToListAsync();
            var ids = active.Select(x => x.Id).ToList();
            var lines = await db.WorkOrderLines.IgnoreQueryFilters().AsNoTracking().Where(x => ids.Contains(x.WorkOrderId))
                .Select(x => new { x.WorkOrderId, x.Description, type = x.Type.ToString(), x.Quantity, unitPrice = x.UnitPrice }).ToListAsync();
            var documents = await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().Where(x => ids.Contains(x.WorkOrderId) && x.SharedWithOwner)
                .Select(x => new { x.WorkOrderId, x.TenantId, x.Id, x.FileName }).ToListAsync();
            var shops = await db.Businesses.AsNoTracking().Where(x => active.Select(a => a.TenantId).Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            return Results.Ok(active.Select(x => new { x.Id, x.Number, shop = shops.GetValueOrDefault(x.TenantId), x.vehicleId, x.plate, status = x.Status.ToString(), x.Mileage, x.CustomerComplaint, x.OpenedAt, x.CompletedAt, x.DeliveredAt, lines = lines.Where(l => l.WorkOrderId == x.Id).Select(l => new { l.Description, l.type, l.Quantity, l.unitPrice }), total = lines.Where(l => l.WorkOrderId == x.Id).Sum(l => l.Quantity * l.unitPrice), documents = documents.Where(d => d.WorkOrderId == x.Id && d.TenantId == x.TenantId).Select(d => new { d.Id, d.FileName, url = $"/api/v1/portal/work-orders/{x.Id}/documents/{d.Id}" }) }));
        });

        portal.MapGet("/work-orders/{id:guid}/documents", async (Guid id, ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user); var email = user.FindFirstValue(ClaimTypes.Email)!;
            var order = await db.WorkOrders.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            var owns = await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == order.VehicleId && x.UserId == userId && x.ValidTo == null);
            var matchedCustomer = await db.Customers.IgnoreQueryFilters().AnyAsync(x => x.Id == order.CustomerId && x.TenantId == order.TenantId && x.Email != null && x.Email.ToLower() == email);
            var linked = await db.CustomerVehicles.IgnoreQueryFilters().AnyAsync(x => x.TenantId == order.TenantId && x.CustomerId == order.CustomerId && x.VehicleId == order.VehicleId);
            if (!owns || !matchedCustomer || !linked) return Results.Forbid();
            return Results.Ok(await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().Where(x => x.TenantId == order.TenantId && x.WorkOrderId == id && x.SharedWithOwner)
                .OrderByDescending(x => x.CreatedAt).Select(x => new DocumentDto(x.Id, x.FileName, x.ContentType, x.SizeBytes, x.Category, x.SharedWithOwner, x.CreatedAt)).ToListAsync());
        });

        portal.MapGet("/work-orders/{id:guid}/documents/{documentId:guid}", async (Guid id, Guid documentId, ClaimsPrincipal user, AppDbContext db, IDocumentStorage storage) =>
        {
            var userId = UserId(user); var email = user.FindFirstValue(ClaimTypes.Email)!;
            var order = await db.WorkOrders.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            var owns = await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == order.VehicleId && x.UserId == userId && x.ValidTo == null);
            var matches = await db.Customers.IgnoreQueryFilters().AnyAsync(x => x.Id == order.CustomerId && x.TenantId == order.TenantId && x.Email != null && x.Email.ToLower() == email)
                && await db.CustomerVehicles.IgnoreQueryFilters().AnyAsync(x => x.TenantId == order.TenantId && x.CustomerId == order.CustomerId && x.VehicleId == order.VehicleId);
            if (!owns || !matches) return Results.Forbid();
            var document = await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == order.TenantId && x.WorkOrderId == id && x.Id == documentId && x.SharedWithOwner);
            if (document is null) return Results.NotFound();
            var path = storage.GetPath(document.StorageKey);
            return File.Exists(path) ? Results.File(path, document.ContentType, document.FileName) : Results.NotFound();
        });

        portal.MapGet("/history", async (Guid? vehicleId, ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var owned = db.VehicleOwnerships.Where(x => x.UserId == userId && x.ValidTo == null).Select(x => x.VehicleId);
            if (vehicleId.HasValue && !await owned.AnyAsync(x => x == vehicleId.Value)) return Results.Forbid();
            var rows = await (from record in db.SharedServiceRecords.IgnoreQueryFilters().AsNoTracking()
                              join business in db.Businesses.AsNoTracking() on record.TenantId equals business.Id
                              where owned.Contains(record.VehicleId) && (!vehicleId.HasValue || record.VehicleId == vehicleId.Value)
                              orderby record.ServicedAt descending
                              select new { record.Id, record.TenantId, record.WorkOrderId, record.VehicleId, vehicle = db.Vehicles.Where(v => v.Id == record.VehicleId).Select(v => v.Plate).FirstOrDefault(), shop = business.Name, record.Summary, record.Mileage, record.ServicedAt, record.DocumentsShared }).Take(100).ToListAsync();
            var workOrderIds = rows.Select(x => x.WorkOrderId).ToList();
            var warrantyByOrder = await db.WorkOrders.IgnoreQueryFilters().AsNoTracking()
                .Where(x => workOrderIds.Contains(x.Id) && (x.WarrantyEndsAt != null || x.WarrantyKmLimit != null))
                .Select(x => new { x.Id, x.WarrantyMonths, x.WarrantyKmLimit, x.WarrantyEndsAt })
                .ToListAsync();
            var documents = await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().Where(x => workOrderIds.Contains(x.WorkOrderId) && x.SharedWithOwner)
                .Select(x => new { x.TenantId, x.WorkOrderId, x.Id, x.FileName }).ToListAsync();
            var activities = await db.WorkOrderActivities.IgnoreQueryFilters().AsNoTracking().Where(x => workOrderIds.Contains(x.WorkOrderId) && x.ShareWithOwner)
                .Select(x => new { x.TenantId, x.WorkOrderId, x.Id, x.Type, x.Summary, x.Note, x.DueAt, x.DueAtMileage, x.CreatedAt, x.CreatedByUserId }).ToListAsync();
            var workItems = await db.WorkOrderLines.IgnoreQueryFilters().AsNoTracking().Where(x => workOrderIds.Contains(x.WorkOrderId))
                .Select(x => new { x.TenantId, x.WorkOrderId, x.Id, Type = x.Type.ToString(), x.Description, x.Quantity }).ToListAsync();
            var diagnoses = await db.WorkOrderDiagnoses.IgnoreQueryFilters().AsNoTracking().Where(x => workOrderIds.Contains(x.WorkOrderId) && x.ShareWithOwner)
                .Select(x => new { x.TenantId, x.WorkOrderId, x.Id, x.VehicleArea, x.IssueType, x.Outcome, x.Note, x.CreatedAt, x.CreatedByUserId }).ToListAsync();
            var checks = await db.WorkOrderQualityCheckItems.IgnoreQueryFilters().AsNoTracking().Where(x => workOrderIds.Contains(x.WorkOrderId) && x.ShareWithOwner)
                .Select(x => new { x.TenantId, x.WorkOrderId, x.Code, x.Label, x.Result, x.Note, x.CheckedAt, x.CheckedByUserId }).ToListAsync();
            var statusRows = await db.WorkOrderStatusChanges.IgnoreQueryFilters().AsNoTracking().Where(x => workOrderIds.Contains(x.WorkOrderId))
                .Select(x => new { x.TenantId, x.WorkOrderId, From = x.FromStatus == null ? null : x.FromStatus.ToString(), To = x.ToStatus.ToString(), x.CreatedAt, x.CreatedByUserId }).ToListAsync();
            var actorIds = activities.Select(x => x.CreatedByUserId).Concat(diagnoses.Select(x => x.CreatedByUserId)).Concat(checks.Select(x => x.CheckedByUserId)).Concat(statusRows.Select(x => x.CreatedByUserId)).Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToList();
            var actorNameRows = await db.Users.AsNoTracking().Where(x => actorIds.Contains(x.Id)).Select(x => new { x.Id, x.FirstName, x.LastName }).ToListAsync();
            var actorNames = actorNameRows.ToDictionary(x => x.Id, x => $"{x.FirstName} {x.LastName}".Trim());
            var actorTitles = await db.Memberships.IgnoreQueryFilters().AsNoTracking().Where(x => actorIds.Contains(x.UserId))
                .Select(x => new { x.TenantId, x.UserId, x.JobTitle }).ToListAsync();
            return Results.Ok(rows.Select(row => new
            {
                row.Id, row.WorkOrderId, row.VehicleId, row.vehicle, row.shop, row.Summary, row.Mileage, row.ServicedAt, row.DocumentsShared,
                warranty = warrantyByOrder.Where(w => w.Id == row.WorkOrderId).Select(w => new { w.WarrantyMonths, w.WarrantyKmLimit, w.WarrantyEndsAt }).FirstOrDefault(),
                documents = row.DocumentsShared ? documents.Where(d => d.TenantId == row.TenantId && d.WorkOrderId == row.WorkOrderId).Select(d => new { d.Id, d.FileName, url = $"/api/v1/portal/history/{row.Id}/documents/{d.Id}" }) : [],
                workItems = workItems.Where(x => x.TenantId == row.TenantId && x.WorkOrderId == row.WorkOrderId).Select(x => new { x.Id, x.Type, x.Description, x.Quantity }),
                activities = activities.Where(x => x.TenantId == row.TenantId && x.WorkOrderId == row.WorkOrderId).Select(x => new { x.Id, x.Type, x.Summary, x.Note, x.DueAt, x.DueAtMileage, x.CreatedAt, actorName = x.CreatedByUserId is Guid userId && actorNames.TryGetValue(userId, out var name) ? name : null, actorJobTitle = x.CreatedByUserId is Guid titleId ? actorTitles.FirstOrDefault(t => t.TenantId == row.TenantId && t.UserId == titleId)?.JobTitle : null }),
                diagnoses = diagnoses.Where(x => x.TenantId == row.TenantId && x.WorkOrderId == row.WorkOrderId).Select(x => new { x.Id, x.VehicleArea, x.IssueType, x.Outcome, x.Note, x.CreatedAt, actorName = x.CreatedByUserId is Guid userId && actorNames.TryGetValue(userId, out var name) ? name : null, actorJobTitle = x.CreatedByUserId is Guid titleId ? actorTitles.FirstOrDefault(t => t.TenantId == row.TenantId && t.UserId == titleId)?.JobTitle : null }),
                qualityChecks = checks.Where(x => x.TenantId == row.TenantId && x.WorkOrderId == row.WorkOrderId).Select(x => new { x.Code, x.Label, x.Result, x.Note, x.CheckedAt, actorName = x.CheckedByUserId is Guid userId && actorNames.TryGetValue(userId, out var name) ? name : null }),
                timeline = statusRows.Where(x => x.TenantId == row.TenantId && x.WorkOrderId == row.WorkOrderId).OrderBy(x => x.CreatedAt).Select(x => new { x.From, x.To, x.CreatedAt, actorName = x.CreatedByUserId is Guid userId && actorNames.TryGetValue(userId, out var name) ? name : null })
            }));
        });

        portal.MapGet("/history/{recordId:guid}/documents", async (Guid recordId, ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var record = await db.SharedServiceRecords.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.Id == recordId);
            if (record is null) return Results.NotFound();
            if (!record.DocumentsShared || !await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == record.VehicleId && x.UserId == userId && x.ValidTo == null)) return Results.Forbid();
            return Results.Ok(await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().Where(x => x.TenantId == record.TenantId && x.WorkOrderId == record.WorkOrderId && x.SharedWithOwner)
                .OrderByDescending(x => x.CreatedAt).Select(x => new DocumentDto(x.Id, x.FileName, x.ContentType, x.SizeBytes, x.Category, x.SharedWithOwner, x.CreatedAt)).ToListAsync());
        });

        portal.MapGet("/history/{recordId:guid}/documents/{documentId:guid}", async (Guid recordId, Guid documentId, ClaimsPrincipal user, AppDbContext db, IDocumentStorage storage) =>
        {
            var userId = UserId(user);
            var record = await db.SharedServiceRecords.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.Id == recordId);
            if (record is null) return Results.NotFound();
            if (!record.DocumentsShared || !await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == record.VehicleId && x.UserId == userId && x.ValidTo == null)) return Results.Forbid();
            var document = await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == record.TenantId && x.WorkOrderId == record.WorkOrderId && x.Id == documentId && x.SharedWithOwner);
            if (document is null) return Results.NotFound();
            var path = storage.GetPath(document.StorageKey);
            return File.Exists(path) ? Results.File(path, document.ContentType, document.FileName) : Results.NotFound();
        });

        portal.MapGet("/history-grants", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            return Results.Ok(await (from grant in db.HistoryGrants.AsNoTracking()
                                     join business in db.Businesses.AsNoTracking() on grant.ShopTenantId equals business.Id
                                     join vehicle in db.Vehicles.AsNoTracking() on grant.VehicleId equals vehicle.Id
                                     where grant.OwnerUserId == userId
                                     orderby grant.GrantedAt descending
                                     select new { grant.Id, grant.VehicleId, vehicle.Plate, shop = business.Name, business.Slug, grant.GrantedAt, grant.ExpiresAt, grant.RevokedAt, grant.IncludeDocuments }).ToListAsync());
        });

        portal.MapPost("/claims", async (PortalClaimRequest request, ClaimsPrincipal user, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(request.Token)) return Results.BadRequest(new { message = "Bağlantı kodu gerekli." });
            var userId = UserId(user);
            var account = await db.Users.SingleAsync(x => x.Id == userId);
            var invite = await db.PortalInvites.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TokenHash == AuthEndpoints.HashToken(request.Token.Trim()));
            if (invite is null) return Results.BadRequest(new { message = "Bağlantı geçersiz veya süresi dolmuş." });
            var error = await AuthEndpoints.RedeemPortalInviteAsync(db, invite, account, account.Email);
            if (error is not null) return Results.Conflict(new { message = error });
            await db.SaveChangesAsync();
            var vehicle = await db.Vehicles.AsNoTracking().SingleOrDefaultAsync(x => x.Id == invite.VehicleId);
            var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == invite.TenantId);
            return Results.Ok(new
            {
                invite.VehicleId,
                invite.TenantId,
                plate = vehicle?.Plate,
                shop = business?.Name,
                message = "Araç hesabınıza bağlandı. Servis geçmişinizi görüntüleyebilirsiniz."
            });
        });

        portal.MapPost("/history-grants", async (HistoryGrantRequest request, ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            if (!await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == request.VehicleId && x.UserId == userId && x.ValidTo == null)) return Results.Forbid();
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Slug == AuthEndpoints.NormalizeSlug(request.ShopSlug));
            if (business is null) return Results.NotFound(new { message = "Servis bulunamadı." });
            if (request.ExpiresAt.HasValue && (request.ExpiresAt <= DateTimeOffset.UtcNow || request.ExpiresAt > DateTimeOffset.UtcNow.AddYears(1)))
                return Results.BadRequest(new { message = "İzin bitişi gelecekte ve en fazla bir yıl sonra olmalı." });
            var grant = new HistoryGrant { VehicleId = request.VehicleId, OwnerUserId = userId, ShopTenantId = business.Id, ExpiresAt = request.ExpiresAt, IncludeDocuments = request.IncludeDocuments };
            db.HistoryGrants.Add(grant);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/portal/history-grants/{grant.Id}", new { grant.Id, grant.VehicleId, shop = business.Name, grant.ExpiresAt, grant.IncludeDocuments });
        });

        portal.MapDelete("/history-grants/{id:guid}", async (Guid id, ClaimsPrincipal user, AppDbContext db) =>
        {
            var grant = await db.HistoryGrants.SingleOrDefaultAsync(x => x.Id == id && x.OwnerUserId == UserId(user));
            if (grant is null) return Results.NotFound();
            grant.RevokedAt ??= DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        portal.MapGet("/shops/{slug}/availability", async (string slug, DateOnly date, Guid? vehicleId, ClaimsPrincipal user, AppDbContext db) =>
        {
            var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Slug == AuthEndpoints.NormalizeSlug(slug));
            if (business is null) return Results.NotFound(new { message = "Servis bulunamadı." });
            if (vehicleId.HasValue && !await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == vehicleId.Value && x.UserId == UserId(user) && x.ValidTo == null))
                return Results.Forbid();
            return Results.Ok(await AppointmentAvailability.GetDayAsync(db, business.Id, business, date, vehicleId));
        });

        portal.MapPost("/appointments", async (PortalAppointmentRequest request, ClaimsPrincipal user, AppDbContext db, RealtimeStream stream) =>
        {
            var userId = UserId(user);
            var email = user.FindFirstValue(ClaimTypes.Email)!;
            if (request.StartsAt <= DateTimeOffset.UtcNow || string.IsNullOrWhiteSpace(request.Reason)) return Results.BadRequest(new { message = "Gelecekte bir randevu zamanı ve açıklama gerekli." });
            if (!await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == request.VehicleId && x.UserId == userId && x.ValidTo == null)) return Results.Forbid();
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Slug == AuthEndpoints.NormalizeSlug(request.ShopSlug));
            if (business is null) return Results.NotFound(new { message = "Servis bulunamadı." });
            var customer = await db.Customers.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TenantId == business.Id && x.Email != null && x.Email.ToLower() == email);
            if (customer is null || !await db.CustomerVehicles.IgnoreQueryFilters().AnyAsync(x => x.TenantId == business.Id && x.CustomerId == customer.Id && x.VehicleId == request.VehicleId))
                return Results.BadRequest(new { message = "Bu servis müşterisi olarak hesabınız doğrulanamadı. Servisten portal daveti isteyin." });
            var check = await AppointmentAvailability.CheckAsync(db, business.Id, business, request.StartsAt, request.VehicleId);
            if (!check.Available)
                return Results.Conflict(new { code = "appointment_slot_full", message = AppointmentAvailability.AlternativeMessage(check.Alternatives), alternatives = check.Alternatives });
            var appointment = new Appointment { TenantId = business.Id, CustomerId = customer.Id, VehicleId = request.VehicleId, StartsAt = check.Slot!.StartsAt, Reason = request.Reason.Trim(), Status = "Scheduled" };
            db.Appointments.Add(appointment);
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("appointment", business.Id, request.VehicleId));
            return Results.Created($"/api/v1/appointments/{appointment.Id}", new { appointment.Id, appointment.StartsAt, appointment.Status, accepted = true, message = "Randevunuz servis müsaitliğine göre onaylandı." });
        });

        portal.MapGet("/appointments", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var email = user.FindFirstValue(ClaimTypes.Email)!;
            var ownedIds = db.VehicleOwnerships.Where(x => x.UserId == userId && x.ValidTo == null).Select(x => x.VehicleId);
            var rows = await (from appointment in db.Appointments.IgnoreQueryFilters().AsNoTracking()
                              join customer in db.Customers.IgnoreQueryFilters().AsNoTracking() on new { appointment.TenantId, appointment.CustomerId } equals new { customer.TenantId, CustomerId = customer.Id }
                              join vehicleLink in db.CustomerVehicles.IgnoreQueryFilters().AsNoTracking() on new { appointment.TenantId, appointment.CustomerId, appointment.VehicleId } equals new { vehicleLink.TenantId, vehicleLink.CustomerId, vehicleLink.VehicleId }
                              join vehicle in db.Vehicles.AsNoTracking() on appointment.VehicleId equals vehicle.Id
                              join business in db.Businesses.AsNoTracking() on appointment.TenantId equals business.Id
                              where (customer.Email ?? "").ToLower() == email && ownedIds.Contains(appointment.VehicleId)
                              orderby appointment.StartsAt descending
                              select new { appointment.Id, shop = business.Name, shopSlug = business.Slug, vehicle.Plate, appointment.VehicleId, appointment.StartsAt, appointment.Reason, appointment.Status, appointment.WorkOrderId }).Take(100).ToListAsync();
            return Results.Ok(rows);
        });

        portal.MapPost("/appointments/{id:guid}/cancel", async (Guid id, ClaimsPrincipal user, AppDbContext db) =>
        {
            var (appointment, error) = await FindOwnedAppointmentAsync(id, user, db);
            if (error is not null) return error;
            if (appointment!.WorkOrderId is not null) return Results.Conflict(new { message = "İş emrine dönüşmüş randevu iptal edilemez." });
            if (appointment.Status is not ("Scheduled" or "Arrived")) return Results.Conflict(new { message = "Bu randevu artık iptal edilemez." });
            appointment.Status = "Cancelled";
            await db.SaveChangesAsync();
            return Results.Ok(new { appointment.Id, appointment.Status });
        });

        portal.MapPost("/appointments/{id:guid}/reschedule", async (Guid id, PortalRescheduleRequest request, ClaimsPrincipal user, AppDbContext db) =>
        {
            if (request.StartsAt <= DateTimeOffset.UtcNow) return Results.BadRequest(new { message = "Gelecekte bir randevu zamanı seçin." });
            var (appointment, error) = await FindOwnedAppointmentAsync(id, user, db);
            if (error is not null) return error;
            if (appointment!.WorkOrderId is not null) return Results.Conflict(new { message = "İş emrine dönüşmüş randevu ertelenemez." });
            if (appointment.Status != "Scheduled") return Results.Conflict(new { message = "Yalnızca onaylı randevu ertelenebilir." });
            if (request.StartsAt.ToUniversalTime() == appointment.StartsAt.ToUniversalTime())
                return Results.Ok(new { appointment.Id, appointment.StartsAt, appointment.Status });
            var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == appointment.TenantId);
            if (business is null) return Results.NotFound();
            var check = await AppointmentAvailability.CheckAsync(db, business.Id, business, request.StartsAt, appointment.VehicleId);
            if (!check.Available)
                return Results.Conflict(new { code = "appointment_slot_full", message = AppointmentAvailability.AlternativeMessage(check.Alternatives), alternatives = check.Alternatives });
            appointment.StartsAt = check.Slot!.StartsAt;
            await db.SaveChangesAsync();
            return Results.Ok(new { appointment.Id, appointment.StartsAt, appointment.Status });
        });

        portal.MapGet("/maintenance", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var owned = db.VehicleOwnerships.Where(x => x.UserId == userId && x.ValidTo == null).Select(x => x.VehicleId);
            var now = DateTimeOffset.UtcNow;
            var rows = await (from activity in db.WorkOrderActivities.IgnoreQueryFilters().AsNoTracking()
                              join order in db.WorkOrders.IgnoreQueryFilters().AsNoTracking() on activity.WorkOrderId equals order.Id
                              join vehicle in db.Vehicles.AsNoTracking() on order.VehicleId equals vehicle.Id
                              join business in db.Businesses.AsNoTracking() on activity.TenantId equals business.Id
                              where owned.Contains(order.VehicleId)
                                    && activity.Type == "FollowUp"
                                    && (activity.DueAt != null || activity.DueAtMileage != null)
                                    && activity.ShareWithOwner
                                    && order.Status != WorkOrderStatus.Cancelled
                              orderby activity.CreatedAt descending
                              select new { Activity = activity, Order = order, Vehicle = vehicle, Business = business }).Take(500).ToListAsync();
            if (rows.Count == 0) return Results.Ok(Array.Empty<object>());

            // A newer follow-up for the same vehicle supersedes older ones.
            var latestPerVehicle = rows.GroupBy(x => x.Vehicle.Id).Select(group => group.First()).ToList();
            var vehicleIds = latestPerVehicle.Select(x => x.Vehicle.Id).Distinct().ToList();
            var readings = await db.VehicleMileageReadings.IgnoreQueryFilters().AsNoTracking()
                .Where(x => vehicleIds.Contains(x.VehicleId))
                .GroupBy(x => x.VehicleId)
                .Select(group => new { VehicleId = group.Key, Mileage = group.Max(x => x.Mileage) })
                .ToDictionaryAsync(x => x.VehicleId, x => x.Mileage);
            var items = latestPerVehicle.Select(row =>
            {
                var latest = MaintenanceReminderRules.LatestMileage(readings, row.Vehicle.Id, row.Order.Mileage);
                var status = MaintenanceReminderRules.StatusOf(row.Activity.DueAt, row.Activity.DueAtMileage, latest, now,
                    row.Business.MaintenanceReminderLeadDays, row.Business.MaintenanceReminderLeadKm);
                return new
                {
                    activityId = row.Activity.Id,
                    vehicleId = row.Vehicle.Id,
                    plate = row.Vehicle.Plate,
                    shop = row.Business.Name,
                    shopSlug = row.Business.Slug,
                    summary = row.Activity.Summary,
                    dueAt = row.Activity.DueAt,
                    dueAtMileage = row.Activity.DueAtMileage,
                    latestMileage = latest,
                    status,
                    createdAt = row.Activity.CreatedAt
                };
            }).OrderBy(x => x.status == "Due" ? 0 : x.status == "DueSoon" ? 1 : 2)
              .ThenBy(x => x.dueAt ?? DateTimeOffset.MaxValue)
              .ThenBy(x => x.dueAtMileage ?? int.MaxValue)
              .ToList();
            return Results.Ok(items);
        });

        portal.MapPost("/work-orders/{id:guid}/rating", async (Guid id, ServiceRatingRequest request, ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var order = await db.WorkOrders.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status != WorkOrderStatus.Delivered) return Results.Conflict(new { message = "Değerlendirme yalnızca teslim edilen işler için yapılabilir." });
            if (!await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == order.VehicleId && x.UserId == userId && x.ValidTo == null)) return Results.Forbid();
            if (request.Score is < 1 or > 5) return Results.BadRequest(new { message = "Puan 1–5 arasında olmalıdır." });
            var comment = string.IsNullOrWhiteSpace(request.Comment) ? null : request.Comment.Trim();
            if ((comment?.Length ?? 0) > 1000) return Results.BadRequest(new { message = "Yorum en fazla 1000 karakter olabilir." });
            if (await db.ServiceRatings.IgnoreQueryFilters().AnyAsync(x => x.TenantId == order.TenantId && x.WorkOrderId == id))
                return Results.Conflict(new { message = "Bu iş için değerlendirme zaten yapıldı." });
            var rating = new ServiceRating { TenantId = order.TenantId, WorkOrderId = id, CustomerId = order.CustomerId, Score = request.Score, Comment = comment };
            db.ServiceRatings.Add(rating);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = order.TenantId, UserId = userId, EntityType = "WorkOrder", EntityId = id,
                FieldName = "Rating", AfterValue = $"{request.Score}/5{(comment is null ? "" : " · " + comment)}",
                Reason = "Araç sahibi servisi değerlendirdi."
            });
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/portal/ratings/{rating.Id}", new { rating.WorkOrderId, rating.Score, rating.Comment, rating.CreatedAt });
        });

        portal.MapGet("/ratings", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var userId = UserId(user);
            var rows = await db.ServiceRatings.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.CreatedByUserId == userId)
                .Select(x => new { x.WorkOrderId, x.Score, x.Comment, x.CreatedAt })
                .ToListAsync();
            return Results.Ok(rows);
        });

        portal.MapPost("/work-orders/{id:guid}/approval", async (Guid id, WorkOrderApprovalRequest request, ClaimsPrincipal user, AppDbContext db, RealtimeStream stream) =>
        {
            var userId = UserId(user);
            var email = user.FindFirstValue(ClaimTypes.Email)!;
            var order = await db.WorkOrders.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            var owns = await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == order.VehicleId && x.UserId == userId && x.ValidTo == null);
            var matchedCustomer = await db.Customers.IgnoreQueryFilters().AnyAsync(x => x.Id == order.CustomerId && x.TenantId == order.TenantId && x.Email != null && x.Email.ToLower() == email);
            var linked = await db.CustomerVehicles.IgnoreQueryFilters().AnyAsync(x => x.TenantId == order.TenantId && x.CustomerId == order.CustomerId && x.VehicleId == order.VehicleId);
            if (!owns || !matchedCustomer || !linked) return Results.Forbid();
            if (order.Status != WorkOrderStatus.AwaitingApproval) return Results.Conflict(new { message = "Bu iş emri müşteri onayı beklemiyor." });
            var next = request.Approved ? WorkOrderStatus.Approved : WorkOrderStatus.Cancelled;
            order.Status = next;
            db.WorkOrderStatusChanges.Add(new WorkOrderStatusChange { TenantId = order.TenantId, WorkOrderId = id, FromStatus = WorkOrderStatus.AwaitingApproval, ToStatus = next, Note = request.Note?.Trim() ?? "Araç sahibi portalından yanıtlandı." });
            db.AuditEvents.Add(new AuditEvent { TenantId = order.TenantId, UserId = userId, EntityType = "WorkOrder", EntityId = id, FieldName = "Status", BeforeValue = WorkOrderStatus.AwaitingApproval.ToString(), AfterValue = next.ToString(), Reason = "Araç sahibi portal onayı." });
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("work-order", order.TenantId, order.VehicleId));
            return Results.Ok(new { order.Id, status = order.Status.ToString() });
        });
    }

    private static Guid UserId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<(Appointment? Appointment, IResult? Error)> FindOwnedAppointmentAsync(Guid id, ClaimsPrincipal user, AppDbContext db)
    {
        var appointment = await db.Appointments.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id);
        if (appointment is null) return (null, Results.NotFound());
        if (!await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == appointment.VehicleId && x.UserId == UserId(user) && x.ValidTo == null))
            return (null, Results.NotFound());
        var email = user.FindFirstValue(ClaimTypes.Email) ?? "";
        var customer = await db.Customers.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TenantId == appointment.TenantId && x.Id == appointment.CustomerId);
        if (customer is null || !string.Equals(customer.Email, email, StringComparison.OrdinalIgnoreCase))
            return (null, Results.NotFound());
        return (appointment, null);
    }

    /// <summary>
    /// Customer cards that belong to this owner: the vehicle is owned and the card e-mail
    /// matches the account. Used for notification preferences across shops.
    /// </summary>
    private static async Task<List<Customer>> LinkedCustomerRecordsAsync(ClaimsPrincipal user, AppDbContext db)
    {
        var userId = UserId(user);
        var email = (user.FindFirstValue(ClaimTypes.Email) ?? "").ToLowerInvariant();
        var vehicleIds = await db.VehicleOwnerships.Where(x => x.UserId == userId && x.ValidTo == null).Select(x => x.VehicleId).ToListAsync();
        if (vehicleIds.Count == 0 || email.Length == 0) return [];
        var links = db.CustomerVehicles.IgnoreQueryFilters().Where(x => vehicleIds.Contains(x.VehicleId));
        return await db.Customers.IgnoreQueryFilters()
            .Where(customer => customer.Email != null && customer.Email.ToLower() == email
                && links.Any(link => link.TenantId == customer.TenantId && link.CustomerId == customer.Id))
            .ToListAsync();
    }
}

public sealed record PortalClaimRequest(string Token);
public sealed record HistoryGrantRequest(Guid VehicleId, string ShopSlug, DateTimeOffset? ExpiresAt, bool IncludeDocuments = false);
public sealed record PortalAppointmentRequest(Guid VehicleId, string ShopSlug, DateTimeOffset StartsAt, string Reason);
public sealed record WorkOrderApprovalRequest(bool Approved, string? Note);
public sealed record VehicleNicknameRequest(string? Nickname);
public sealed record PortalRescheduleRequest(DateTimeOffset StartsAt);
public sealed record PortalNotificationPreferencesRequest(bool NotifyEmail, bool NotifySms);
public sealed record ServiceRatingRequest(int Score, string? Comment = null);
