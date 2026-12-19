using System.Data;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Inter-branch stock transfers. Sending deducts from the source branch immediately,
/// receiving adds to the target, cancelling puts the stock back.
/// </summary>
public static class StockTransferEndpoints
{
    public static void MapStockTransferEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("/stock-transfers").RequireAuthorization("Shop");

        shop.MapGet("", async (AppDbContext db, TenantScope scope) =>
        {
            var query = db.StockTransfers.AsNoTracking().Include(x => x.Lines).AsQueryable();
            if (scope.BranchId is Guid branch) query = query.Where(x => x.FromBranchId == branch || x.ToBranchId == branch);
            var rows = await query.OrderByDescending(x => x.CreatedAt).Take(100).ToListAsync();
            var branchIds = rows.SelectMany(x => new[] { x.FromBranchId, x.ToBranchId }).Distinct().ToList();
            var branchNames = await db.Branches.AsNoTracking().Where(x => branchIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var partIds = rows.SelectMany(x => x.Lines).Select(x => x.PartId).Distinct().ToList();
            var parts = await db.InventoryParts.AsNoTracking().Where(x => partIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => (x.Sku, x.Name));
            return Results.Ok(rows.Select(x => ToDto(x, branchNames, parts)));
        }).RequireAuthorization("Finance");

        shop.MapPost("", async (StockTransferRequest request, AppDbContext db, TenantScope scope) =>
        {
            var fromBranch = request.FromBranchId ?? scope.OperationBranchId;
            if (fromBranch is not Guid source) return Results.BadRequest(new { message = "Kaynak şube seçin." });
            if (request.ToBranchId is not Guid target || target == source) return Results.BadRequest(new { message = "Farklı bir hedef şube seçin." });
            if (scope.AllowedBranchIds.Count > 0 && (!scope.AllowedBranchIds.Contains(source) || !scope.AllowedBranchIds.Contains(target)))
                return Results.Forbid();
            if (!await db.Branches.AnyAsync(x => x.Id == target && x.IsActive)) return Results.BadRequest(new { message = "Hedef şube bulunamadı." });
            var lines = request.Lines ?? [];
            if (lines.Count is < 1 or > 100 || lines.Any(x => x.Quantity <= 0))
                return Results.BadRequest(new { message = "Transfer için 1–100 satır ve pozitif miktar gerekli." });
            if (lines.GroupBy(x => x.PartId).Any(group => group.Count() > 1))
                return Results.BadRequest(new { message = "Aynı parça tek satırda birleştirilmelidir." });
            var partIds = lines.Select(x => x.PartId).Distinct().ToList();

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var parts = await db.InventoryParts.Where(x => partIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
            if (parts.Count != partIds.Count) return Results.BadRequest(new { message = "Satırlardan biri bu işletmede bulunmuyor." });
            foreach (var line in lines)
            {
                var available = await BranchStockLedger.AvailableAsync(db, source, line.PartId);
                if (available < line.Quantity)
                    return Results.Conflict(new { message = $"{parts[line.PartId].Name} için kaynak şubede yeterli stok yok. Mevcut: {available:0.###}, gerekli: {line.Quantity:0.###}." });
            }
            var count = await db.StockTransfers.CountAsync();
            var transfer = new StockTransfer
            {
                Number = $"TR-{DateTime.UtcNow:yyMMdd}-{count + 1:0000}",
                FromBranchId = source,
                ToBranchId = target,
                Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim(),
                Status = "Sent"
            };
            transfer.Lines = lines.Select(x => new StockTransferLine { PartId = x.PartId, Quantity = x.Quantity }).ToList();
            db.StockTransfers.Add(transfer);
            foreach (var line in transfer.Lines)
            {
                var part = parts[line.PartId];
                await BranchStockLedger.ApplyAsync(db, source, part, -line.Quantity);
                db.StockMovements.Add(new StockMovement
                {
                    PartId = part.Id, QuantityDelta = -line.Quantity,
                    Reason = $"Şube transferi {transfer.Number} (gönderim)",
                    IdempotencyKey = $"transfer-out:{transfer.Id}:{line.Id}"
                });
            }
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "StockTransfer", EntityId = transfer.Id,
                FieldName = "Created", AfterValue = transfer.Number, Reason = "Şubeler arası stok transferi oluşturuldu."
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/v1/stock-transfers/{transfer.Id}", new { transfer.Id, transfer.Number });
        }).RequireAuthorization("Finance");

        shop.MapPost("/{id:guid}/receive", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            var transfer = await db.StockTransfers.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (transfer is null) return Results.NotFound();
            if (transfer.Status != "Sent") return Results.Conflict(new { message = "Bu transfer zaten kapanmış." });
            if (scope.BranchId is Guid selected && transfer.ToBranchId != selected)
                return Results.Json(new { message = "Transfer yalnızca hedef şubede teslim alınabilir." }, statusCode: StatusCodes.Status403Forbidden);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            foreach (var line in transfer.Lines)
            {
                var part = await db.InventoryParts.SingleAsync(x => x.Id == line.PartId);
                await BranchStockLedger.ApplyAsync(db, transfer.ToBranchId, part, line.Quantity);
                db.StockMovements.Add(new StockMovement
                {
                    PartId = part.Id, QuantityDelta = line.Quantity,
                    Reason = $"Şube transferi {transfer.Number} (teslim)",
                    IdempotencyKey = $"transfer-in:{transfer.Id}:{line.Id}"
                });
            }
            transfer.Status = "Received";
            transfer.ReceivedAt = DateTimeOffset.UtcNow;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "StockTransfer", EntityId = transfer.Id,
                FieldName = "Received", AfterValue = transfer.Number, Reason = "Şubeler arası transfer teslim alındı."
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { transfer.Id, transfer.Status });
        }).RequireAuthorization("Finance");

        shop.MapPost("/{id:guid}/cancel", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            var transfer = await db.StockTransfers.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (transfer is null) return Results.NotFound();
            if (transfer.Status != "Sent") return Results.Conflict(new { message = "Yalnızca gönderilmiş transfer iptal edilebilir." });
            if (scope.BranchId is Guid selected && transfer.FromBranchId != selected)
                return Results.Json(new { message = "Transfer yalnızca kaynak şubede iptal edilebilir." }, statusCode: StatusCodes.Status403Forbidden);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            foreach (var line in transfer.Lines)
            {
                var part = await db.InventoryParts.SingleAsync(x => x.Id == line.PartId);
                await BranchStockLedger.ApplyAsync(db, transfer.FromBranchId, part, line.Quantity);
                db.StockMovements.Add(new StockMovement
                {
                    PartId = part.Id, QuantityDelta = line.Quantity,
                    Reason = $"Şube transferi {transfer.Number} (iptal)",
                    IdempotencyKey = $"transfer-cancel:{transfer.Id}:{line.Id}"
                });
            }
            transfer.Status = "Cancelled";
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "StockTransfer", EntityId = transfer.Id,
                FieldName = "Cancelled", AfterValue = transfer.Number, Reason = "Şubeler arası transfer iptal edildi."
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { transfer.Id, transfer.Status });
        }).RequireAuthorization("Manager");
    }

    private static StockTransferDto ToDto(StockTransfer transfer, IReadOnlyDictionary<Guid, string> branchNames, IReadOnlyDictionary<Guid, (string Sku, string Name)> parts) =>
        new(transfer.Id, transfer.Number, transfer.FromBranchId, branchNames.GetValueOrDefault(transfer.FromBranchId) ?? "Şube",
            transfer.ToBranchId, branchNames.GetValueOrDefault(transfer.ToBranchId) ?? "Şube", transfer.Status, transfer.Note,
            transfer.CreatedAt, transfer.ReceivedAt,
            transfer.Lines.OrderBy(x => x.CreatedAt).Select(x =>
            {
                var known = parts.TryGetValue(x.PartId, out var part);
                return new StockTransferLineDto(x.Id, x.PartId, known ? part.Sku : "—", known ? part.Name : "Silinmiş parça", x.Quantity);
            }).ToList());
}

public sealed record StockTransferLineRequest(Guid PartId, decimal Quantity);
public sealed record StockTransferRequest(Guid? FromBranchId, Guid? ToBranchId, string? Note, List<StockTransferLineRequest>? Lines);
public sealed record StockTransferLineDto(Guid Id, Guid PartId, string Sku, string Name, decimal Quantity);
public sealed record StockTransferDto(Guid Id, string Number, Guid FromBranchId, string FromBranch, Guid ToBranchId, string ToBranch, string Status, string? Note,
    DateTimeOffset CreatedAt, DateTimeOffset? ReceivedAt, List<StockTransferLineDto> Lines);
