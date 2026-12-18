using System.Data;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class OperationsEndpoints
{
    public static void MapOperationsEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("").RequireAuthorization("Shop");

        shop.MapGet("/dashboard", async (AppDbContext db, System.Security.Claims.ClaimsPrincipal user) =>
        {
            var today = LocalDate(DateTimeOffset.UtcNow);
            var dayStart = LocalStart(today);
            var dayEnd = dayStart.AddDays(1);
            var monthStart = new DateOnly(today.Year, today.Month, 1);
            var openOrders = await db.WorkOrders.CountAsync(x => x.Status != WorkOrderStatus.Delivered && x.Status != WorkOrderStatus.Cancelled);
            var awaiting = await db.WorkOrders.CountAsync(x => x.Status == WorkOrderStatus.AwaitingApproval);
            var completedToday = await db.WorkOrders.CountAsync(x => x.CompletedAt >= dayStart && x.CompletedAt < dayEnd);
            var monthIncome = await db.CashEntries.Where(x => x.Type == "Income" && x.EntryDate >= monthStart).SumAsync(x => (decimal?)x.Amount) ?? 0;
            var lowStock = await db.InventoryParts.CountAsync(x => x.QuantityOnHand <= x.ReorderLevel);
            var nextAppointments = await db.Appointments.Where(x => x.StartsAt >= DateTimeOffset.UtcNow && x.Status == "Scheduled").OrderBy(x => x.StartsAt).Take(5)
                .Join(db.Customers, a => a.CustomerId, c => c.Id, (a, c) => new { a.Id, c.Name, a.StartsAt, a.Reason }).ToListAsync();
            var canViewFinance = user.FindFirst("membership_role")?.Value is "Owner" or "Manager" or "Accountant";
            return Results.Ok(new { today, openOrders, awaitingApproval = awaiting, completedToday, monthIncome = canViewFinance ? monthIncome : (decimal?)null, lowStock, nextAppointments });
        });

        shop.MapGet("/inventory", async (string? q, AppDbContext db) =>
        {
            var parts = db.InventoryParts.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q)) parts = parts.Where(x => x.Sku.ToLower().Contains(q.Trim().ToLower()) || x.Name.ToLower().Contains(q.Trim().ToLower()));
            return Results.Ok(await parts.OrderBy(x => x.Name).Take(250).Select(x => new InventoryPartDto(x.Id, x.Sku, x.Name, x.Unit, x.QuantityOnHand, x.ReorderLevel, x.CostPrice, x.SalePrice)).ToListAsync());
        }).RequireAuthorization("Finance");

        shop.MapGet("/inventory/catalog", async (string? q, AppDbContext db) =>
        {
            var parts = db.InventoryParts.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q)) parts = parts.Where(x => x.Sku.ToLower().Contains(q.Trim().ToLower()) || x.Name.ToLower().Contains(q.Trim().ToLower()));
            return Results.Ok(await parts.OrderBy(x => x.Name).Take(250).Select(x => new InventoryCatalogDto(x.Id, x.Sku, x.Name, x.Unit, x.QuantityOnHand, x.SalePrice)).ToListAsync());
        });

        shop.MapPost("/inventory", async (InventoryPartRequest request, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(request.Sku) || string.IsNullOrWhiteSpace(request.Name) || request.CostPrice < 0 || request.SalePrice < 0 || request.InitialQuantity < 0)
                return Results.BadRequest(new { message = "Stok kodu, ad ve sıfırdan küçük olmayan fiyat/miktar girin." });
            var sku = request.Sku.Trim().ToUpperInvariant();
            if (await db.InventoryParts.AnyAsync(x => x.Sku == sku)) return Results.Conflict(new { message = "Bu stok kodu zaten kayıtlı." });
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var part = new InventoryPart { Sku = sku, Name = request.Name.Trim(), Unit = request.Unit?.Trim(), ReorderLevel = request.ReorderLevel, CostPrice = request.CostPrice, SalePrice = request.SalePrice, QuantityOnHand = request.InitialQuantity };
            db.InventoryParts.Add(part);
            if (request.InitialQuantity > 0) db.StockMovements.Add(new StockMovement { PartId = part.Id, QuantityDelta = request.InitialQuantity, Reason = "Açılış stoku", IdempotencyKey = $"opening:{part.Id}" });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/v1/inventory/{part.Id}", new InventoryPartDto(part.Id, part.Sku, part.Name, part.Unit, part.QuantityOnHand, part.ReorderLevel, part.CostPrice, part.SalePrice));
        }).RequireAuthorization("Finance");

        shop.MapPost("/inventory/{id:guid}/adjustments", async (Guid id, StockAdjustmentRequest request, AppDbContext db) =>
        {
            if (request.QuantityDelta == 0 || string.IsNullOrWhiteSpace(request.Reason) || string.IsNullOrWhiteSpace(request.IdempotencyKey))
                return Results.BadRequest(new { message = "Sıfır olmayan miktar, gerekçe ve yinelenmeye karşı koruma anahtarı gerekli." });
            if (await db.StockMovements.AnyAsync(x => x.IdempotencyKey == request.IdempotencyKey)) return Results.Ok(new { duplicate = true });
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var part = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == id);
            if (part is null) return Results.NotFound();
            if (part.QuantityOnHand + request.QuantityDelta < 0) return Results.Conflict(new { message = "Stok miktarı sıfırın altına inemez." });
            part.QuantityOnHand += request.QuantityDelta;
            db.StockMovements.Add(new StockMovement { PartId = id, QuantityDelta = request.QuantityDelta, Reason = request.Reason.Trim(), IdempotencyKey = request.IdempotencyKey.Trim() });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { part.Id, part.QuantityOnHand });
        }).RequireAuthorization("Finance");

        shop.MapGet("/stock-movements", async (Guid? partId, AppDbContext db) =>
        {
            var q = db.StockMovements.AsNoTracking();
            if (partId.HasValue) q = q.Where(x => x.PartId == partId.Value);
            var rows = await q.OrderByDescending(x => x.CreatedAt).Take(100).Join(db.InventoryParts, m => m.PartId, p => p.Id, (m, p) => new { m.Id, m.PartId, part = p.Name, p.Sku, m.QuantityDelta, m.Reason, m.CreatedAt, m.WorkOrderId }).ToListAsync();
            return Results.Ok(rows);
        }).RequireAuthorization("Finance");

        shop.MapGet("/appointments", async (DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var q = db.Appointments.AsNoTracking();
            if (from.HasValue) q = q.Where(x => x.StartsAt >= LocalStart(from.Value));
            if (to.HasValue) q = q.Where(x => x.StartsAt < LocalStart(to.Value.AddDays(1)));
            return Results.Ok(await q.OrderBy(x => x.StartsAt).Join(db.Customers, a => a.CustomerId, c => c.Id, (a, c) => new { a.Id, a.CustomerId, customer = c.Name, c.Phone, a.VehicleId, a.StartsAt, a.Reason, a.Status }).Take(200).ToListAsync());
        });

        shop.MapPost("/appointments", async (AppointmentRequest request, AppDbContext db) =>
        {
            if (request.StartsAt <= DateTimeOffset.UtcNow || string.IsNullOrWhiteSpace(request.Reason)) return Results.BadRequest(new { message = "Gelecekte bir randevu zamanı ve açıklama gerekli." });
            if (!await db.CustomerVehicles.AnyAsync(x => x.CustomerId == request.CustomerId && x.VehicleId == request.VehicleId)) return Results.BadRequest(new { message = "Müşteri ile araç eşleşmiyor." });
            var appointment = new Appointment { CustomerId = request.CustomerId, VehicleId = request.VehicleId, StartsAt = request.StartsAt, Reason = request.Reason.Trim() };
            db.Appointments.Add(appointment);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/appointments/{appointment.Id}", new { appointment.Id, appointment.StartsAt, appointment.Status });
        });

        shop.MapPatch("/appointments/{id:guid}", async (Guid id, AppointmentStatusRequest request, AppDbContext db) =>
        {
            if (request.Status is not ("Scheduled" or "Arrived" or "Cancelled" or "NoShow")) return Results.BadRequest(new { message = "Randevu durumu geçersiz." });
            var appointment = await db.Appointments.SingleOrDefaultAsync(x => x.Id == id);
            if (appointment is null) return Results.NotFound();
            appointment.Status = request.Status;
            await db.SaveChangesAsync();
            return Results.Ok(new { appointment.Id, appointment.Status });
        });

        shop.MapGet("/cash-entries", async (DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var q = db.CashEntries.AsNoTracking();
            if (from.HasValue) q = q.Where(x => x.EntryDate >= from.Value);
            if (to.HasValue) q = q.Where(x => x.EntryDate <= to.Value);
            return Results.Ok(await q.OrderByDescending(x => x.EntryDate).Take(250).ToListAsync());
        }).RequireAuthorization("Finance");

        shop.MapPost("/cash-entries", async (CashEntryRequest request, AppDbContext db) =>
        {
            if (request.Type is not ("Income" or "Expense") || request.Amount <= 0 || string.IsNullOrWhiteSpace(request.Category))
                return Results.BadRequest(new { message = "Tür, kategori ve sıfırdan büyük tutar girin." });
            if (request.WorkOrderId.HasValue && !await db.WorkOrders.AnyAsync(x => x.Id == request.WorkOrderId.Value)) return Results.BadRequest(new { message = "İş emri bulunamadı." });
            var entry = new CashEntry { Type = request.Type, Category = request.Category.Trim(), Description = request.Description.Trim(), Amount = request.Amount, EntryDate = request.EntryDate ?? LocalDate(DateTimeOffset.UtcNow), WorkOrderId = request.WorkOrderId };
            db.CashEntries.Add(entry);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/cash-entries/{entry.Id}", entry);
        }).RequireAuthorization("Finance");

        shop.MapGet("/reports/operations", async (DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var today = LocalDate(DateTimeOffset.UtcNow);
            var start = from ?? new DateOnly(today.Year, today.Month, 1);
            var end = to ?? today;
            var entries = await db.CashEntries.Where(x => x.EntryDate >= start && x.EntryDate <= end).GroupBy(x => x.Type)
                .Select(g => new { type = g.Key, total = g.Sum(x => x.Amount), count = g.Count() }).ToListAsync();
            var orders = await db.WorkOrders.Where(x => x.OpenedAt >= LocalStart(start) && x.OpenedAt < LocalStart(end.AddDays(1)))
                .GroupBy(x => x.Status).Select(g => new { status = g.Key.ToString(), count = g.Count() }).ToListAsync();
            var lowStock = await db.InventoryParts.Where(x => x.QuantityOnHand <= x.ReorderLevel).Select(x => new { x.Sku, x.Name, x.QuantityOnHand, x.ReorderLevel }).ToListAsync();
            return Results.Ok(new { from = start, to = end, cash = entries, workOrders = orders, lowStock });
        }).RequireAuthorization("Finance");

        shop.MapGet("/billing", async (AppDbContext db) =>
        {
            var subscription = await db.Subscriptions.OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (subscription is null) return Results.NotFound();
            var invoiceRows = await db.Invoices.AsNoTracking().OrderByDescending(x => x.IssuedAt).Take(24)
                .Select(x => new { x.Id, x.Number, x.Amount, x.Currency, status = x.Status.ToString(), x.IssuedAt, x.DueAt }).ToListAsync();
            var invoiceIds = invoiceRows.Select(x => x.Id).ToList();
            var payments = await db.Payments.AsNoTracking().Where(x => invoiceIds.Contains(x.InvoiceId)).ToListAsync();
            var paymentIds = payments.Select(x => x.Id).ToList();
            var attempts = await db.PaymentAttempts.AsNoTracking().Where(x => paymentIds.Contains(x.PaymentId)).OrderByDescending(x => x.AttemptNumber).ToListAsync();
            var invoices = invoiceRows.Select(invoice =>
            {
                var payment = payments.FirstOrDefault(x => x.InvoiceId == invoice.Id);
                var attempt = payment is null ? null : attempts.FirstOrDefault(x => x.PaymentId == payment.Id);
                return new { invoice.Id, invoice.Number, invoice.Amount, invoice.Currency, invoice.status, invoice.IssuedAt, invoice.DueAt, paymentStatus = payment?.Status.ToString(), checkoutUrl = attempt?.CheckoutUrl };
            }).ToList();
            return Results.Ok(new { subscription.Status, subscription.MonthlyPrice, subscription.Currency, subscription.TrialStartsAt, subscription.TrialEndsAt, renewalDay = 5, graceDays = 3, invoices });
        }).RequireAuthorization("Finance");

        shop.MapPost("/billing/invoices/{invoiceId:guid}/checkout", async (Guid invoiceId, AppDbContext db, IPaymentGateway gateway, CancellationToken ct) =>
        {
            if (!gateway.IsConfigured) return Results.Problem("Ödeme sağlayıcısı henüz yapılandırılmadı.", statusCode: StatusCodes.Status503ServiceUnavailable);
            var invoice = await db.Invoices.SingleOrDefaultAsync(x => x.Id == invoiceId);
            if (invoice is null) return Results.NotFound();
            if (invoice.Status is InvoiceStatus.Paid or InvoiceStatus.Void) return Results.Conflict(new { message = "Bu fatura için ödeme başlatılamaz." });
            var payment = await db.Payments.SingleOrDefaultAsync(x => x.InvoiceId == invoice.Id);
            if (payment is null) return Results.NotFound();
            var lastAttempt = await db.PaymentAttempts.Where(x => x.PaymentId == payment.Id).OrderByDescending(x => x.AttemptNumber).FirstOrDefaultAsync();
            if (!string.IsNullOrWhiteSpace(lastAttempt?.CheckoutUrl)) return Results.Ok(new { checkoutUrl = lastAttempt.CheckoutUrl });
            var checkout = await gateway.CreateCheckoutAsync(invoice, payment, ct);
            if (checkout is null) return Results.Problem("Ödeme sağlayıcısı ödeme bağlantısı oluşturamadı.", statusCode: StatusCodes.Status502BadGateway);
            if (lastAttempt is null)
            {
                lastAttempt = new PaymentAttempt { PaymentId = payment.Id, AttemptNumber = 1 };
                db.PaymentAttempts.Add(lastAttempt);
            }
            else if (lastAttempt.Status is not "CheckoutPending")
            {
                lastAttempt = new PaymentAttempt { PaymentId = payment.Id, AttemptNumber = lastAttempt.AttemptNumber + 1 };
                db.PaymentAttempts.Add(lastAttempt);
            }
            lastAttempt.Status = "CheckoutReady";
            lastAttempt.CheckoutUrl = checkout.CheckoutUrl;
            lastAttempt.ProviderReference = checkout.ProviderReference;
            payment.ProviderReference = checkout.ProviderReference;
            await db.SaveChangesAsync();
            return Results.Ok(new { checkoutUrl = checkout.CheckoutUrl });
        }).RequireAuthorization("Finance");
    }

    private static DateOnly LocalDate(DateTimeOffset value) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(value, TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul")).DateTime);
    private static DateTimeOffset LocalStart(DateOnly date)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");
        var local = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        return new DateTimeOffset(local, zone.GetUtcOffset(local)).ToUniversalTime();
    }
}

public sealed record InventoryPartDto(Guid Id, string Sku, string Name, string? Unit, decimal QuantityOnHand, decimal ReorderLevel, decimal CostPrice, decimal SalePrice);
public sealed record InventoryCatalogDto(Guid Id, string Sku, string Name, string? Unit, decimal QuantityOnHand, decimal SalePrice);
public sealed record InventoryPartRequest(string Sku, string Name, string? Unit, decimal InitialQuantity, decimal ReorderLevel, decimal CostPrice, decimal SalePrice);
public sealed record StockAdjustmentRequest(decimal QuantityDelta, string Reason, string IdempotencyKey);
public sealed record AppointmentRequest(Guid CustomerId, Guid VehicleId, DateTimeOffset StartsAt, string Reason);
public sealed record AppointmentStatusRequest(string Status);
public sealed record CashEntryRequest(string Type, string Category, string Description, decimal Amount, DateOnly? EntryDate, Guid? WorkOrderId);