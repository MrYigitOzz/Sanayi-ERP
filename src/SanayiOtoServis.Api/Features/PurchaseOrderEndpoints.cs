using System.Data;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Purchase orders turn the reorder suggestions into a tracked supplier order.
/// Receiving a line reuses the stock receipt, stock movement and audit tables,
/// so warehouse history stays consistent with manual goods receipts.
/// </summary>
public static class PurchaseOrderEndpoints
{
    public static void MapPurchaseOrderEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("/inventory/purchase-orders").RequireAuthorization("Shop");

        shop.MapGet("", async (string? status, AppDbContext db) =>
        {
            var query = db.PurchaseOrders.AsNoTracking().Include(x => x.Lines).AsQueryable();
            if (!string.IsNullOrWhiteSpace(status)) query = query.Where(x => x.Status == status);
            var rows = await query.OrderByDescending(x => x.CreatedAt).Take(100).ToListAsync();
            var supplierIds = rows.Where(x => x.SupplierId.HasValue).Select(x => x.SupplierId!.Value).Distinct().ToList();
            var supplierNames = await db.Suppliers.AsNoTracking().Where(x => supplierIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var partIds = rows.SelectMany(x => x.Lines).Select(x => x.PartId).Distinct().ToList();
            var parts = await db.InventoryParts.AsNoTracking().Where(x => partIds.Contains(x.Id))
                .Select(x => new { x.Id, x.Sku, x.Name }).ToDictionaryAsync(x => x.Id, x => new PartLabel(x.Sku, x.Name));
            return Results.Ok(rows.Select(x => ToDto(x, x.SupplierId is Guid id && supplierNames.TryGetValue(id, out var name) ? name : null, parts)).ToList());
        }).RequireAuthorization("Finance");

        shop.MapGet("/{id:guid}", async (Guid id, AppDbContext db) =>
        {
            var dto = await LoadDtoAsync(db, id);
            return dto is null ? Results.NotFound() : Results.Ok(dto);
        }).RequireAuthorization("Finance");

        shop.MapPost("", async (PurchaseOrderRequest request, AppDbContext db, TenantScope scope) =>
        {
            var lines = request.Lines ?? [];
            var error = await ValidateLinesAsync(db, lines);
            if (error is not null) return Results.BadRequest(new { message = error });
            if (request.SupplierId is Guid supplierId && !await db.Suppliers.AnyAsync(x => x.Id == supplierId))
                return Results.BadRequest(new { message = "Tedarikçi bulunamadı." });
            if ((request.Note?.Trim().Length ?? 0) > 500)
                return Results.BadRequest(new { message = "Sipariş notu en fazla 500 karakter olabilir." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var count = await db.PurchaseOrders.IgnoreQueryFilters().CountAsync(x => x.TenantId == scope.TenantId);
            var order = new PurchaseOrder
            {
                Number = $"SA-{DateTime.UtcNow:yyMMdd}-{count + 1:0000}",
                SupplierId = request.SupplierId,
                ExpectedOn = request.ExpectedOn,
                Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim(),
                Status = "PendingApproval"
            };
            order.Lines = lines.Select(line => new PurchaseOrderLine { PartId = line.PartId, Quantity = line.Quantity, UnitCost = line.UnitCost }).ToList();
            db.PurchaseOrders.Add(order);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "PurchaseOrder", EntityId = order.Id,
                FieldName = "Created", AfterValue = order.Number, Reason = "Satın alma siparişi oluşturuldu."
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/v1/inventory/purchase-orders/{order.Id}", await LoadDtoAsync(db, order.Id));
        }).RequireAuthorization("Finance");

        shop.MapPut("/{id:guid}", async (Guid id, PurchaseOrderHeaderRequest request, AppDbContext db) =>
        {
            var order = await db.PurchaseOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status is "Received" or "Cancelled")
                return Results.Conflict(new { message = "Teslim alınan veya iptal edilen sipariş düzenlenemez." });
            if (request.SupplierId is Guid supplierId && !await db.Suppliers.AnyAsync(x => x.Id == supplierId))
                return Results.BadRequest(new { message = "Tedarikçi bulunamadı." });
            if ((request.Note?.Trim().Length ?? 0) > 500)
                return Results.BadRequest(new { message = "Sipariş notu en fazla 500 karakter olabilir." });
            order.SupplierId = request.SupplierId;
            order.ExpectedOn = request.ExpectedOn;
            order.Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
            await db.SaveChangesAsync();
            return Results.Ok(await LoadDtoAsync(db, id));
        }).RequireAuthorization("Finance");

        shop.MapPost("/{id:guid}/approve", async (Guid id, AppDbContext db, TenantScope scope, ClaimsPrincipal actor) =>
        {
            var order = await db.PurchaseOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status != "PendingApproval") return Results.Conflict(new { message = "Yalnızca onay bekleyen siparişler onaylanabilir." });
            var total = await db.PurchaseOrderLines.Where(x => x.PurchaseOrderId == id).SumAsync(x => x.Quantity * x.UnitCost);
            var limit = await db.Businesses.Where(x => x.Id == order.TenantId).Select(x => x.PurchaseApprovalLimit).SingleOrDefaultAsync();
            var role = actor.FindFirstValue("membership_role");
            if (role is null && scope.UserId is Guid userId)
                role = await db.Memberships.Where(x => x.UserId == userId && x.IsActive).Select(x => x.Role).FirstOrDefaultAsync();
            if (!PurchaseApproval.CanApprove(total, limit, role))
                return Results.Json(new
                {
                    code = "owner_approval_required",
                    message = $"Bu sipariş {total:N2} TL tutarında ve onay limiti {limit:N2} TL. Yalnızca işletme sahibi onaylayabilir."
                }, statusCode: StatusCodes.Status403Forbidden);
            order.Status = "Ordered";
            order.OrderedAt = DateTimeOffset.UtcNow;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "PurchaseOrder", EntityId = order.Id,
                FieldName = "Approved", AfterValue = order.Number, Reason = "Satın alma siparişi onaylandı."
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { order.Id, order.Status });
        }).RequireAuthorization("Manager");

        shop.MapPost("/{id:guid}/receive", async (Guid id, PurchaseOrderReceiveRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (string.IsNullOrWhiteSpace(request.IdempotencyKey) || request.IdempotencyKey.Length > 120)
                return Results.BadRequest(new { message = "Teslim alma anahtarı boş olamaz ve 120 karakteri aşmamalı." });
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var order = await db.PurchaseOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status == "PendingApproval")
                return Results.Conflict(new { message = "Sipariş henüz onaylanmadı; önce yönetici onayı gerekir." });
            if (order.Status is "Received" or "Cancelled")
                return Results.Conflict(new { message = "Bu sipariş zaten kapanmış." });

            var requested = request.Lines is { Count: > 0 }
                ? request.Lines
                : order.Lines.Where(x => x.Quantity > x.ReceivedQuantity).Select(x => new PurchaseOrderReceiveLine(x.Id, x.Quantity - x.ReceivedQuantity)).ToList();
            if (requested.Count == 0) return Results.BadRequest(new { message = "Teslim alınacak satır yok." });
            if (requested.GroupBy(x => x.LineId).Any(group => group.Count() > 1))
                return Results.BadRequest(new { message = "Aynı satır birden fazla kez gönderilemez." });
            foreach (var item in requested)
            {
                var line = order.Lines.SingleOrDefault(x => x.Id == item.LineId);
                if (line is null) return Results.BadRequest(new { message = "Sipariş satırı bulunamadı." });
                if (item.Quantity <= 0) return Results.BadRequest(new { message = "Teslim alınan miktar sıfırdan büyük olmalıdır." });
                if (item.Quantity > line.Quantity - line.ReceivedQuantity)
                    return Results.BadRequest(new { message = "Teslim alınan miktar kalan sipariş miktarını aşamaz." });
            }

            var partIds = requested.Select(x => order.Lines.Single(line => line.Id == x.LineId).PartId).Distinct().ToList();
            var parts = await db.InventoryParts.Where(x => partIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
            if (parts.Count != partIds.Count) return Results.BadRequest(new { message = "Siparişteki parçalardan biri artık stokta yok." });

            var key = request.IdempotencyKey.Trim();
            var payload = string.Join("|", requested.OrderBy(x => x.LineId)
                .Select(x => $"{x.LineId:N}:{x.Quantity.ToString(CultureInfo.InvariantCulture)}"));
            var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{order.Id:N}|{payload}")));
            var prior = await db.StockReceipts.AsNoTracking().SingleOrDefaultAsync(x => x.IdempotencyKey == key);
            if (prior is not null)
                return prior.PayloadHash == hash
                    ? Results.Ok(await LoadDtoAsync(db, id))
                    : Results.Conflict(new { message = "Bu teslim alma anahtarı farklı bir içerikle daha önce kullanılmış." });

            var supplierName = order.SupplierId is Guid supplierId2
                ? await db.Suppliers.Where(x => x.Id == supplierId2).Select(x => x.Name).SingleOrDefaultAsync()
                : null;
            var receipt = new StockReceipt { IdempotencyKey = key, PayloadHash = hash, SupplierName = supplierName, Reference = order.Number };
            db.StockReceipts.Add(receipt);
            foreach (var item in requested)
            {
                var line = order.Lines.Single(x => x.Id == item.LineId);
                var part = parts[line.PartId];
                await BranchStockLedger.ApplyAsync(db, order.BranchId, part, item.Quantity);
                line.ReceivedQuantity += item.Quantity;
                db.StockReceiptLines.Add(new StockReceiptLine { ReceiptId = receipt.Id, PartId = part.Id, Quantity = item.Quantity });
                db.StockMovements.Add(new StockMovement
                {
                    PartId = part.Id, QuantityDelta = item.Quantity,
                    Reason = $"Satın alma {order.Number} teslim alındı",
                    IdempotencyKey = $"po-receipt:{key}:{line.Id:N}"
                });
            }
            order.Status = PurchaseOrderRules.StatusAfterReceive(order.Lines.Select(x => (x.Quantity, x.ReceivedQuantity)));
            if (order.Status == "Received") order.ReceivedAt = DateTimeOffset.UtcNow;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "PurchaseOrder", EntityId = order.Id,
                FieldName = "Received",
                AfterValue = string.Join(", ", requested.Select(x => x.Quantity.ToString("0.###", CultureInfo.InvariantCulture))),
                Reason = $"Satın alma siparişi teslim alındı ({order.Status})."
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(await LoadDtoAsync(db, id));
        }).RequireAuthorization("Finance");

        shop.MapPost("/{id:guid}/cancel", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.PurchaseOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status == "Received") return Results.Conflict(new { message = "Teslim alınan sipariş iptal edilemez." });
            if (order.Status != "Cancelled")
            {
                order.Status = "Cancelled";
                db.AuditEvents.Add(new AuditEvent
                {
                    TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "PurchaseOrder", EntityId = order.Id,
                    FieldName = "Cancelled", AfterValue = order.Number, Reason = "Satın alma siparişi iptal edildi."
                });
                await db.SaveChangesAsync();
            }
            return Results.Ok(await LoadDtoAsync(db, id));
        }).RequireAuthorization("Finance");
    }

    private static async Task<string?> ValidateLinesAsync(AppDbContext db, List<PurchaseOrderLineRequest> lines)
    {
        if (lines.Count is < 1 or > 100) return "Siparişte 1–100 kalem olmalıdır.";
        if (lines.Any(x => x.Quantity <= 0 || x.UnitCost < 0)) return "Miktar sıfırdan büyük, birim maliyet negatif olmamalıdır.";
        if (lines.GroupBy(x => x.PartId).Any(group => group.Count() > 1)) return "Aynı parça tek satırda birleştirilmelidir.";
        var ids = lines.Select(x => x.PartId).Distinct().ToList();
        if (await db.InventoryParts.CountAsync(x => ids.Contains(x.Id)) != ids.Count) return "Kalemlerden biri bu işletmede bulunmuyor.";
        return null;
    }

    private static async Task<PurchaseOrderDto?> LoadDtoAsync(AppDbContext db, Guid id)
    {
        var order = await db.PurchaseOrders.AsNoTracking().Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
        if (order is null) return null;
        var supplierName = order.SupplierId is Guid supplierId
            ? await db.Suppliers.AsNoTracking().Where(x => x.Id == supplierId).Select(x => x.Name).SingleOrDefaultAsync()
            : null;
        var partIds = order.Lines.Select(x => x.PartId).Distinct().ToList();
        var parts = await db.InventoryParts.AsNoTracking().Where(x => partIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Sku, x.Name }).ToDictionaryAsync(x => x.Id, x => new PartLabel(x.Sku, x.Name));
        return ToDto(order, supplierName, parts);
    }

    private static PurchaseOrderDto ToDto(PurchaseOrder order, string? supplierName, IReadOnlyDictionary<Guid, PartLabel> parts)
    {
        var lines = order.Lines.OrderBy(x => x.CreatedAt).Select(x =>
        {
            parts.TryGetValue(x.PartId, out var part);
            return new PurchaseOrderLineDto(x.Id, x.PartId, part?.Sku ?? "—", part?.Name ?? "Silinmiş parça", x.Quantity, x.ReceivedQuantity, x.UnitCost);
        }).ToList();
        return new PurchaseOrderDto(order.Id, order.Number, order.SupplierId, supplierName, order.Status, order.ExpectedOn, order.Note,
            order.OrderedAt, order.ReceivedAt, order.CreatedAt,
            lines.Sum(x => x.Quantity * x.UnitCost), lines.Sum(x => x.ReceivedQuantity * x.UnitCost), lines);
    }

    public sealed record PartLabel(string Sku, string Name);
}

public sealed record PurchaseOrderLineRequest(Guid PartId, decimal Quantity, decimal UnitCost);
public sealed record PurchaseOrderRequest(Guid? SupplierId, DateOnly? ExpectedOn, string? Note, List<PurchaseOrderLineRequest>? Lines);
public sealed record PurchaseOrderHeaderRequest(Guid? SupplierId, DateOnly? ExpectedOn, string? Note);
public sealed record PurchaseOrderReceiveLine(Guid LineId, decimal Quantity);
public sealed record PurchaseOrderReceiveRequest(string IdempotencyKey, List<PurchaseOrderReceiveLine>? Lines);
public sealed record PurchaseOrderLineDto(Guid Id, Guid PartId, string Sku, string PartName, decimal Quantity, decimal ReceivedQuantity, decimal UnitCost);
public sealed record PurchaseOrderDto(Guid Id, string Number, Guid? SupplierId, string? SupplierName, string Status, DateOnly? ExpectedOn, string? Note,
    DateTimeOffset? OrderedAt, DateTimeOffset? ReceivedAt, DateTimeOffset CreatedAt, decimal Total, decimal ReceivedTotal, List<PurchaseOrderLineDto> Lines);
