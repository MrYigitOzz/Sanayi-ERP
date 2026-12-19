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

        shop.MapGet("/dashboard", async (AppDbContext db, System.Security.Claims.ClaimsPrincipal user, TenantScope scope) =>
        {
            var today = LocalDate(DateTimeOffset.UtcNow);
            var dayStart = LocalStart(today);
            var dayEnd = dayStart.AddDays(1);
            var monthStart = new DateOnly(today.Year, today.Month, 1);
            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var canViewFinanceRole = user.FindFirst("membership_role")?.Value is "Owner" or "Manager" or "Accountant";
            var canViewFinance = canViewFinanceRole && scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Finance);
            var canViewInventory = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory);
            var canViewAppointments = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Appointments);
            var openOrders = await db.WorkOrders.CountAsync(x => x.Status != WorkOrderStatus.Delivered && x.Status != WorkOrderStatus.Cancelled);
            var awaiting = await db.WorkOrders.CountAsync(x => x.Status == WorkOrderStatus.AwaitingApproval);
            var completedToday = await db.WorkOrders.CountAsync(x => x.CompletedAt >= dayStart && x.CompletedAt < dayEnd);
            var monthIncome = canViewFinance
                ? await db.CashEntries.Where(x => x.Type == "Income" && x.EntryDate >= monthStart).SumAsync(x => (decimal?)x.Amount) ?? 0
                : (decimal?)null;
            var lowStock = canViewInventory
                ? scope.BranchId is Guid stockBranch
                    ? await (from part in db.InventoryParts
                             join stock in db.BranchStocks.Where(s => s.BranchId == stockBranch) on part.Id equals stock.PartId into stocks
                             from stock in stocks.DefaultIfEmpty()
                             where (stock == null ? 0m : stock.QuantityOnHand) <= part.ReorderLevel
                             select part.Id).CountAsync()
                    : await db.InventoryParts.CountAsync(x => x.QuantityOnHand <= x.ReorderLevel)
                : (int?)null;
            var nextAppointments = await db.Appointments.Where(x => x.StartsAt >= DateTimeOffset.UtcNow && x.Status == "Scheduled").OrderBy(x => x.StartsAt).Take(5)
                .Join(db.Customers, a => a.CustomerId, c => c.Id, (a, c) => new { a.Id, a.VehicleId, Name = c.CompanyName ?? (c.LastName == "" ? c.FirstName : c.FirstName + " " + c.LastName), a.StartsAt, a.Reason })
                .Join(db.Vehicles, a => a.VehicleId, v => v.Id, (a, v) => new { a.Id, a.Name, a.StartsAt, a.Reason, v.Plate }).ToListAsync();
            if (!canViewAppointments) nextAppointments.Clear();
            var ratingScores = await db.ServiceRatings.Select(x => x.Score).ToListAsync();
            var ratingAverage = ratingScores.Count == 0 ? (double?)null : Math.Round(ratingScores.Average(), 1);
            return Results.Ok(new { today, openOrders, awaitingApproval = awaiting, completedToday, monthIncome, lowStock, nextAppointments, ratingAverage, ratingCount = ratingScores.Count });
        });

        // Customer feedback left in the portal after delivery.
        shop.MapGet("/ratings", async (int? take, AppDbContext db) =>
        {
            var joined = from rating in db.ServiceRatings.AsNoTracking()
                         join order in db.WorkOrders.AsNoTracking() on rating.WorkOrderId equals order.Id
                         join customer in db.Customers.AsNoTracking() on order.CustomerId equals customer.Id
                         join vehicle in db.Vehicles.AsNoTracking() on order.VehicleId equals vehicle.Id
                         orderby rating.CreatedAt descending
                         select new
                         {
                             rating.Id, rating.WorkOrderId, rating.Score, rating.Comment, rating.CreatedAt,
                             Number = order.Number,
                             CustomerName = customer.CompanyName ?? ((customer.FirstName + " " + customer.LastName).Trim()),
                             vehicle.Plate
                         };
            return Results.Ok(await joined.Take(Math.Clamp(take ?? 20, 1, 100)).ToListAsync());
        });

        shop.MapGet("/inventory", async (string? q, int? skip, int? take, AppDbContext db, TenantScope scope) =>
        {
            var parts = db.InventoryParts.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var value = q.Trim().ToLower();
                parts = parts.Where(x => x.Sku.ToLower().Contains(value) || x.Name.ToLower().Contains(value) || (x.Size != null && x.Size.ToLower().Contains(value)) || (x.Barcode != null && x.Barcode.ToLower().Contains(value)));
            }
            var pageSize = Math.Clamp(take ?? 100, 1, 500);
            var rows = await parts.OrderBy(x => x.Name).ThenBy(x => x.Size).Skip(Math.Max(0, skip ?? 0)).Take(pageSize).ToListAsync();
            var supplierIds = rows.Where(x => x.SupplierId.HasValue).Select(x => x.SupplierId!.Value).Distinct().ToList();
            var supplierNames = supplierIds.Count == 0 ? new Dictionary<Guid, string>() : await db.Suppliers.AsNoTracking().Where(x => supplierIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var branchQuantities = await BranchQuantitiesAsync(db, scope.BranchId, rows.Select(x => x.Id));
            var branchPrices = await BranchPricesAsync(db, scope.BranchId, rows.Select(x => x.Id));
            return Results.Ok(rows.Select(x =>
            {
                var dto = ToInventoryPartDto(x, x.SupplierId is Guid id && supplierNames.TryGetValue(id, out var name) ? name : null);
                return scope.BranchId is null ? dto : dto with { QuantityOnHand = branchQuantities.GetValueOrDefault(x.Id), SalePrice = branchPrices.GetValueOrDefault(x.Id, dto.SalePrice) };
            }));
        }).RequireAuthorization("Finance");

        shop.MapGet("/inventory/catalog", async (string? q, int? skip, int? take, AppDbContext db, TenantScope scope) =>
        {
            var parts = db.InventoryParts.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var value = q.Trim().ToLower();
                parts = parts.Where(x => x.Sku.ToLower().Contains(value) || x.Name.ToLower().Contains(value) || (x.Size != null && x.Size.ToLower().Contains(value)) || (x.Barcode != null && x.Barcode.ToLower().Contains(value)));
            }
            var pageSize = Math.Clamp(take ?? 100, 1, 500);
            var rows = await parts.OrderBy(x => x.Name).ThenBy(x => x.Size).Skip(Math.Max(0, skip ?? 0)).Take(pageSize).Select(x => new InventoryCatalogDto(x.Id, x.Sku, x.Barcode, x.Name, x.Size, x.Unit, x.UnitsPerPackage, x.QuantityOnHand, x.SalePrice)).ToListAsync();
            if (scope.BranchId is null) return Results.Ok(rows);
            var branchQuantities = await BranchQuantitiesAsync(db, scope.BranchId, rows.Select(x => x.Id));
            var branchPrices = await BranchPricesAsync(db, scope.BranchId, rows.Select(x => x.Id));
            return Results.Ok(rows.Select(x => x with { QuantityOnHand = branchQuantities.GetValueOrDefault(x.Id), SalePrice = branchPrices.GetValueOrDefault(x.Id, x.SalePrice) }));
        });

        shop.MapGet("/inventory/lookup", async (string? code, AppDbContext db, TenantScope scope) =>
        {
            var value = code?.Trim();
            if (string.IsNullOrWhiteSpace(value)) return Results.BadRequest(new { message = "Barkod veya stok kodu gerekli." });
            var part = await db.InventoryParts.AsNoTracking().Where(x => x.Barcode == value)
                .Select(x => new InventoryPartDto(x.Id, x.Sku, x.Barcode, x.Name, x.Size, x.Unit, x.UnitsPerPackage, x.QuantityOnHand, x.ReorderLevel, x.CostPrice, x.SalePrice)).FirstOrDefaultAsync();
            part ??= await db.InventoryParts.AsNoTracking().Where(x => x.Sku == value.ToUpperInvariant())
                .Select(x => new InventoryPartDto(x.Id, x.Sku, x.Barcode, x.Name, x.Size, x.Unit, x.UnitsPerPackage, x.QuantityOnHand, x.ReorderLevel, x.CostPrice, x.SalePrice)).SingleOrDefaultAsync();
            if (part is not null && scope.BranchId is Guid lookupBranch)
            {
                var branchPrice = await db.BranchPartPrices.Where(x => x.BranchId == lookupBranch && x.PartId == part.Id).Select(x => (decimal?)x.SalePrice).FirstOrDefaultAsync();
                part = part with { QuantityOnHand = await BranchStockLedger.AvailableAsync(db, lookupBranch, part.Id), SalePrice = branchPrice ?? part.SalePrice };
            }
            return part is null ? Results.NotFound(new { message = "Bu kodla eşleşen parça yok. Yeni parça kartı oluşturabilir veya kodu eşleştirebilirsiniz." }) : Results.Ok(part);
        }).RequireAuthorization("Finance");

        shop.MapPost("/inventory", async (InventoryPartRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (!TryNormalizePartFields(request.Sku, request.Name, request.Size, request.Unit, request.UnitsPerPackage, out var sku, out var name, out var size, out var unit, out var unitsPerPackage, out var fieldError))
                return Results.BadRequest(new { message = fieldError });
            if (request.CostPrice < 0 || request.SalePrice < 0 || request.InitialQuantity < 0 || request.ReorderLevel < 0)
                return Results.BadRequest(new { message = "Fiyat ve miktarlar sıfırdan küçük olamaz." });
            if (await db.InventoryParts.AnyAsync(x => x.Sku == sku)) return Results.Conflict(new { message = "Bu stok kodu zaten kayıtlı." });
            var barcode = NormalizeBarcode(request.Barcode);
            if (barcode is { Length: > 120 }) return Results.BadRequest(new { message = "Barkod en fazla 120 karakter olabilir." });
            if (barcode is not null && await db.InventoryParts.AnyAsync(x => x.Barcode == barcode)) return Results.Conflict(new { message = "Bu barkod başka bir parça kartında kayıtlı." });
            if (request.SupplierId is Guid supplierId && !await db.Suppliers.AnyAsync(x => x.Id == supplierId)) return Results.BadRequest(new { message = "Seçilen tedarikçi bu işletmede bulunamadı." });
            if (scope.OperationBranchId is not Guid openingBranch) return Results.BadRequest(new { message = "Stok girişi için bir şube seçin." });
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var part = new InventoryPart { Sku = sku, Barcode = barcode, Name = name, Size = size, Unit = unit, UnitsPerPackage = unitsPerPackage, ReorderLevel = request.ReorderLevel, CostPrice = request.CostPrice, SalePrice = request.SalePrice, QuantityOnHand = 0, SupplierId = request.SupplierId };
            db.InventoryParts.Add(part);
            if (request.InitialQuantity > 0)
            {
                db.StockMovements.Add(new StockMovement { PartId = part.Id, QuantityDelta = request.InitialQuantity, Reason = "Açılış stoku", IdempotencyKey = $"opening:{part.Id}" });
                await BranchStockLedger.ApplyAsync(db, openingBranch, part, request.InitialQuantity);
            }
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            var supplierName = request.SupplierId is Guid createdSupplierId ? await db.Suppliers.Where(x => x.Id == createdSupplierId).Select(x => x.Name).SingleAsync() : null;
            return Results.Created($"/api/v1/inventory/{part.Id}", ToInventoryPartDto(part, supplierName));
        }).RequireAuthorization("Finance");

        shop.MapPut("/inventory/{id:guid}", async (Guid id, InventoryPartUpdateRequest request, AppDbContext db) =>
        {
            var part = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == id);
            if (part is null) return Results.NotFound();
            if (!TryNormalizePartFields(request.Sku, request.Name, request.Size, request.Unit, request.UnitsPerPackage, out var sku, out var name, out var size, out var unit, out var unitsPerPackage, out var fieldError))
                return Results.BadRequest(new { message = fieldError });
            if (request.CostPrice < 0 || request.SalePrice < 0 || request.ReorderLevel < 0)
                return Results.BadRequest(new { message = "Fiyat ve miktarlar sıfırdan küçük olamaz." });
            var barcode = NormalizeBarcode(request.Barcode);
            if (barcode is { Length: > 120 }) return Results.BadRequest(new { message = "Barkod en fazla 120 karakter olabilir." });
            if (await db.InventoryParts.AnyAsync(x => x.Id != id && x.Sku == sku)) return Results.Conflict(new { message = "Bu stok kodu zaten kayıtlı." });
            if (barcode is not null && await db.InventoryParts.AnyAsync(x => x.Id != id && x.Barcode == barcode)) return Results.Conflict(new { message = "Bu barkod başka bir parça kartında kayıtlı." });
            if (request.SupplierId is Guid supplierId && !await db.Suppliers.AnyAsync(x => x.Id == supplierId)) return Results.BadRequest(new { message = "Seçilen tedarikçi bu işletmede bulunamadı." });
            part.Sku = sku;
            part.Barcode = barcode;
            part.Name = name;
            part.Size = size;
            part.Unit = unit;
            part.UnitsPerPackage = unitsPerPackage;
            part.ReorderLevel = request.ReorderLevel;
            part.CostPrice = request.CostPrice;
            part.SalePrice = request.SalePrice;
            part.SupplierId = request.SupplierId;
            if (request.BranchPrices is { Count: > 0 } branchPrices)
            {
                if (branchPrices.Any(x => x.SalePrice < 0)) return Results.BadRequest(new { message = "Şube fiyatı negatif olamaz." });
                var branchIds = branchPrices.Select(x => x.BranchId).Distinct().ToList();
                if (await db.Branches.CountAsync(x => branchIds.Contains(x.Id)) != branchIds.Count)
                    return Results.BadRequest(new { message = "Fiyat verilen şubelerden biri bu işletmede bulunmuyor." });
                var existing = await db.BranchPartPrices.Where(x => x.PartId == id).ToDictionaryAsync(x => x.BranchId);
                foreach (var item in branchPrices)
                {
                    existing.TryGetValue(item.BranchId, out var priceRow);
                    if (item.SalePrice == part.SalePrice) { if (priceRow is not null) db.BranchPartPrices.Remove(priceRow); continue; }
                    if (priceRow is null) db.BranchPartPrices.Add(new BranchPartPrice { BranchId = item.BranchId, PartId = id, SalePrice = item.SalePrice });
                    else priceRow.SalePrice = item.SalePrice;
                }
            }
            await db.SaveChangesAsync();
            var supplierName = request.SupplierId is Guid savedSupplierId ? await db.Suppliers.Where(x => x.Id == savedSupplierId).Select(x => x.Name).SingleAsync() : null;
            return Results.Ok(ToInventoryPartDto(part, supplierName));
        }).RequireAuthorization("Finance");

        shop.MapPost("/inventory/receipts", async (StockReceiptRequest request, AppDbContext db, TenantScope scope, CancellationToken ct) =>
        {
            if (scope.OperationBranchId is not Guid receiptBranch) return Results.BadRequest(new { message = "Mal kabulü için bir şube seçin." });
            if (string.IsNullOrWhiteSpace(request.IdempotencyKey) || request.IdempotencyKey.Length > 120 || request.Lines.Count is < 1 or > 100 || request.Lines.Any(x => x.Quantity <= 0))
                return Results.BadRequest(new { message = "Mal kabulü için anahtar ve 1–100 arası pozitif miktarlı satır gerekli." });
            if (request.Lines.GroupBy(x => x.PartId).Any(g => g.Count() > 1))
                return Results.BadRequest(new { message = "Aynı parça tek satırda birleştirilmelidir." });
            var payload = string.Join("|", new[] { request.SupplierName?.Trim() ?? "", request.Reference?.Trim() ?? "" }
                .Concat(request.Lines.OrderBy(x => x.PartId).Select(x => $"{x.PartId:N}:{x.Quantity.ToString(System.Globalization.CultureInfo.InvariantCulture)}")));
            var payloadHash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(payload)));
            var key = request.IdempotencyKey.Trim();
            var prior = await db.StockReceipts.AsNoTracking().SingleOrDefaultAsync(x => x.IdempotencyKey == key, ct);
            if (prior is not null)
                return prior.PayloadHash == payloadHash
                    ? Results.Ok(new { receiptId = prior.Id, duplicate = true })
                    : Results.Conflict(new { message = "Bu mal kabul anahtarı farklı içerikle daha önce kullanılmış." });

            var partIds = request.Lines.Select(x => x.PartId).ToArray();
            var parts = await db.InventoryParts.Where(x => partIds.Contains(x.Id)).ToListAsync(ct);
            if (parts.Count != partIds.Length) return Results.BadRequest(new { message = "Satırlardan biri bu işletmede bulunmuyor." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            var receipt = new StockReceipt
            {
                IdempotencyKey = key,
                PayloadHash = payloadHash,
                SupplierName = string.IsNullOrWhiteSpace(request.SupplierName) ? null : request.SupplierName.Trim(),
                Reference = string.IsNullOrWhiteSpace(request.Reference) ? null : request.Reference.Trim()
            };
            db.StockReceipts.Add(receipt);
            foreach (var line in request.Lines)
            {
                var part = parts.Single(x => x.Id == line.PartId);
                await BranchStockLedger.ApplyAsync(db, receiptBranch, part, line.Quantity, ct);
                db.StockReceiptLines.Add(new StockReceiptLine { ReceiptId = receipt.Id, PartId = part.Id, Quantity = line.Quantity });
                var detail = string.Join(" · ", new[] { "Mal kabulü", receipt.SupplierName, receipt.Reference }.Where(x => !string.IsNullOrWhiteSpace(x)));
                db.StockMovements.Add(new StockMovement { PartId = part.Id, QuantityDelta = line.Quantity, Reason = detail, IdempotencyKey = $"receipt:{key}:{part.Id:N}" });
            }
            try
            {
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
            }
            catch (DbUpdateException)
            {
                await tx.RollbackAsync(ct);
                var duplicate = await db.StockReceipts.AsNoTracking().SingleOrDefaultAsync(x => x.IdempotencyKey == key, ct);
                if (duplicate is not null && duplicate.PayloadHash == payloadHash) return Results.Ok(new { receiptId = duplicate.Id, duplicate = true });
                throw;
            }
            return Results.Ok(new { receiptId = receipt.Id, duplicate = false });
        }).RequireAuthorization("Finance");

        shop.MapPost("/inventory/{id:guid}/adjustments", async (Guid id, StockAdjustmentRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (request.QuantityDelta == 0 || string.IsNullOrWhiteSpace(request.Reason) || string.IsNullOrWhiteSpace(request.IdempotencyKey))
                return Results.BadRequest(new { message = "Sıfır olmayan miktar, gerekçe ve yinelenmeye karşı koruma anahtarı gerekli." });
            if (scope.OperationBranchId is not Guid adjustmentBranch) return Results.BadRequest(new { message = "Stok düzeltmesi için bir şube seçin." });
            if (await db.StockMovements.AnyAsync(x => x.IdempotencyKey == request.IdempotencyKey)) return Results.Ok(new { duplicate = true });
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var part = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == id);
            if (part is null) return Results.NotFound();
            var branchQuantity = await BranchStockLedger.AvailableAsync(db, adjustmentBranch, id);
            if (branchQuantity + request.QuantityDelta < 0) return Results.Conflict(new { message = "Şube stok miktarı sıfırın altına inemez." });
            await BranchStockLedger.ApplyAsync(db, adjustmentBranch, part, request.QuantityDelta);
            db.StockMovements.Add(new StockMovement { PartId = id, QuantityDelta = request.QuantityDelta, Reason = request.Reason.Trim(), IdempotencyKey = request.IdempotencyKey.Trim() });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { part.Id, quantityOnHand = branchQuantity + request.QuantityDelta });
        }).RequireAuthorization("Finance");

        shop.MapGet("/inventory/{id:guid}/branch-prices", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            var part = await db.InventoryParts.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id);
            if (part is null) return Results.NotFound();
            var branches = await db.Branches.AsNoTracking().Where(x => scope.AllowedBranchIds.Contains(x.Id))
                .OrderBy(x => x.CreatedAt).ThenBy(x => x.Name).ToListAsync();
            var overrides = await db.BranchPartPrices.AsNoTracking().Where(x => x.PartId == id).ToDictionaryAsync(x => x.BranchId, x => x.SalePrice);
            return Results.Ok(branches.Select(x => new BranchPriceDto(x.Id, x.Name, overrides.GetValueOrDefault(x.Id, part.SalePrice), overrides.ContainsKey(x.Id))));
        }).RequireAuthorization("Finance");

        shop.MapGet("/stock-movements", async (Guid? partId, AppDbContext db) =>
        {
            var q = db.StockMovements.AsNoTracking();
            if (partId.HasValue) q = q.Where(x => x.PartId == partId.Value);
            var rows = await q.OrderByDescending(x => x.CreatedAt).Take(100).Join(db.InventoryParts, m => m.PartId, p => p.Id, (m, p) => new { m.Id, m.PartId, part = p.Name, p.Sku, m.QuantityDelta, m.Reason, m.CreatedAt, m.WorkOrderId }).ToListAsync();
            return Results.Ok(rows);
        }).RequireAuthorization("Finance");

        // Supplier directory powers reorder suggestions and stock receipts.
        shop.MapGet("/inventory/suppliers", async (AppDbContext db) =>
        {
            var suppliers = await db.Suppliers.AsNoTracking().OrderBy(x => x.Name).ToListAsync();
            var linked = await db.InventoryParts.Where(x => x.SupplierId != null).GroupBy(x => x.SupplierId!.Value)
                .Select(group => new { SupplierId = group.Key, Count = group.Count() }).ToDictionaryAsync(x => x.SupplierId, x => x.Count);
            return Results.Ok(suppliers.Select(x => new SupplierDto(x.Id, x.Name, x.Phone, x.Email, x.Notes, linked.GetValueOrDefault(x.Id))));
        }).RequireAuthorization("Finance");

        shop.MapPost("/inventory/suppliers", async (SupplierRequest request, AppDbContext db) =>
        {
            var error = ValidateSupplier(request);
            if (error is not null) return Results.BadRequest(new { message = error });
            var name = request.Name!.Trim();
            if (await db.Suppliers.AnyAsync(x => x.Name == name)) return Results.Conflict(new { message = "Bu adla bir tedarikçi zaten var." });
            var supplier = new Supplier { Name = name, Phone = TrimmedOrNull(request.Phone), Email = TrimmedOrNull(request.Email)?.ToLowerInvariant(), Notes = TrimmedOrNull(request.Notes) };
            db.Suppliers.Add(supplier);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/inventory/suppliers/{supplier.Id}", new SupplierDto(supplier.Id, supplier.Name, supplier.Phone, supplier.Email, supplier.Notes, 0));
        }).RequireAuthorization("Finance");

        shop.MapPut("/inventory/suppliers/{id:guid}", async (Guid id, SupplierRequest request, AppDbContext db) =>
        {
            var supplier = await db.Suppliers.SingleOrDefaultAsync(x => x.Id == id);
            if (supplier is null) return Results.NotFound();
            var error = ValidateSupplier(request);
            if (error is not null) return Results.BadRequest(new { message = error });
            var name = request.Name!.Trim();
            if (await db.Suppliers.AnyAsync(x => x.Id != id && x.Name == name)) return Results.Conflict(new { message = "Bu adla başka bir tedarikçi var." });
            supplier.Name = name;
            supplier.Phone = TrimmedOrNull(request.Phone);
            supplier.Email = TrimmedOrNull(request.Email)?.ToLowerInvariant();
            supplier.Notes = TrimmedOrNull(request.Notes);
            await db.SaveChangesAsync();
            var partCount = await db.InventoryParts.CountAsync(x => x.SupplierId == id);
            return Results.Ok(new SupplierDto(supplier.Id, supplier.Name, supplier.Phone, supplier.Email, supplier.Notes, partCount));
        }).RequireAuthorization("Finance");

        shop.MapDelete("/inventory/suppliers/{id:guid}", async (Guid id, AppDbContext db) =>
        {
            var supplier = await db.Suppliers.SingleOrDefaultAsync(x => x.Id == id);
            if (supplier is null) return Results.NotFound();
            // Parts stay in stock; they simply lose their preferred supplier.
            foreach (var part in await db.InventoryParts.Where(x => x.SupplierId == id).ToListAsync()) part.SupplierId = null;
            db.Suppliers.Remove(supplier);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Finance");

        // Low-stock parts turned into a shopping list with quantities and estimated cost.
        shop.MapGet("/inventory/purchase-suggestions", async (AppDbContext db, TenantScope scope) =>
        {
            var parts = await db.InventoryParts.AsNoTracking()
                .OrderBy(x => x.Name)
                .Select(x => new { x.Id, x.Sku, x.Name, x.Size, x.Unit, x.QuantityOnHand, x.ReorderLevel, x.CostPrice, x.SupplierId }).ToListAsync();
            var branchQuantities = await BranchQuantitiesAsync(db, scope.BranchId, parts.Select(x => x.Id));
            var low = parts
                .Select(x => new { x.Id, x.Sku, x.Name, x.Size, x.Unit, QuantityOnHand = scope.BranchId is null ? x.QuantityOnHand : branchQuantities.GetValueOrDefault(x.Id), x.ReorderLevel, x.CostPrice, x.SupplierId })
                .Where(x => x.QuantityOnHand <= x.ReorderLevel).ToList();
            var supplierIds = low.Where(x => x.SupplierId.HasValue).Select(x => x.SupplierId!.Value).Distinct().ToList();
            var supplierNames = await db.Suppliers.AsNoTracking().Where(x => supplierIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var items = low.Select(x =>
            {
                var suggested = PurchasePlanning.SuggestedQuantity(x.QuantityOnHand, x.ReorderLevel);
                return new PurchaseSuggestionDto(x.Id, x.Sku, x.Name, x.Size, x.Unit, x.QuantityOnHand, x.ReorderLevel, suggested, x.CostPrice,
                    suggested * x.CostPrice, x.SupplierId, x.SupplierId is Guid supplierId && supplierNames.TryGetValue(supplierId, out var supplierName) ? supplierName : null);
            }).ToList();
            return Results.Ok(new PurchaseSuggestionReportDto(items, items.Count, items.Sum(x => x.EstimatedCost)));
        }).RequireAuthorization("Finance");

        shop.MapGet("/appointments", async (DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var q = db.Appointments.AsNoTracking();
            if (from.HasValue) q = q.Where(x => x.StartsAt >= LocalStart(from.Value));
            if (to.HasValue) q = q.Where(x => x.StartsAt < LocalStart(to.Value.AddDays(1)));
            return Results.Ok(await q.OrderBy(x => x.StartsAt)
                .Join(db.Customers, a => a.CustomerId, c => c.Id, (a, c) => new { a.Id, a.CustomerId, customer = c.CompanyName ?? (c.LastName == "" ? c.FirstName : c.FirstName + " " + c.LastName), c.Phone, a.VehicleId, a.StartsAt, a.Reason, a.Status, a.WorkOrderId })
                .Join(db.Vehicles, a => a.VehicleId, v => v.Id, (a, v) => new { a.Id, a.CustomerId, a.customer, a.Phone, a.VehicleId, v.Plate, a.StartsAt, a.Reason, a.Status, a.WorkOrderId })
                .Take(200).ToListAsync());
        });

        shop.MapGet("/appointments/availability", async (DateOnly date, Guid? vehicleId, AppDbContext db, TenantScope scope) =>
        {
            var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == scope.TenantId);
            if (business is null) return Results.NotFound();
            return Results.Ok(await AppointmentAvailability.GetDayAsync(db, business.Id, business, date, vehicleId));
        });

        shop.MapGet("/appointments/settings", async (AppDbContext db, TenantScope scope) =>
        {
            var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == scope.TenantId);
            return business is null ? Results.NotFound() : Results.Ok(new AppointmentSettingsDto(
                business.AppointmentOpenTime, business.AppointmentCloseTime, business.AppointmentSlotMinutes,
                business.AppointmentCapacityPerSlot, business.AppointmentWorkingDays));
        }).RequireAuthorization("Manager");

        shop.MapPut("/appointments/settings", async (AppointmentSettingsRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (!TimeOnly.TryParseExact(request.OpenTime?.Trim(), ["HH:mm", "H:mm"], System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var open) ||
                !TimeOnly.TryParseExact(request.CloseTime?.Trim(), ["HH:mm", "H:mm"], System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var close))
                return Results.BadRequest(new { message = "Açılış ve kapanış saatleri SS:dd biçiminde olmalı." });
            if (close <= open) return Results.BadRequest(new { message = "Kapanış saati açılıştan sonra olmalı." });
            if (request.SlotMinutes is < 15 or > 240) return Results.BadRequest(new { message = "Randevu aralığı 15–240 dakika arasında olmalı." });
            if (request.CapacityPerSlot is < 1 or > 20) return Results.BadRequest(new { message = "Aynı saatte kapasite 1–20 arasında olmalı." });
            var days = request.WorkingDays.Where(x => x is >= 1 and <= 7).Distinct().OrderBy(x => x).ToList();
            if (days.Count == 0) return Results.BadRequest(new { message = "En az bir çalışma günü seçin." });
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == scope.TenantId);
            if (business is null) return Results.NotFound();
            business.AppointmentOpenTime = open.ToString("HH:mm");
            business.AppointmentCloseTime = close.ToString("HH:mm");
            business.AppointmentSlotMinutes = request.SlotMinutes;
            business.AppointmentCapacityPerSlot = request.CapacityPerSlot;
            business.AppointmentWorkingDays = string.Join(",", days);
            await db.SaveChangesAsync();
            return Results.Ok(new AppointmentSettingsDto(business.AppointmentOpenTime, business.AppointmentCloseTime, business.AppointmentSlotMinutes, business.AppointmentCapacityPerSlot, business.AppointmentWorkingDays));
        }).RequireAuthorization("Manager");

        shop.MapPost("/appointments", async (AppointmentRequest request, AppDbContext db, TenantScope scope, RealtimeStream stream) =>
        {
            if (request.StartsAt <= DateTimeOffset.UtcNow || string.IsNullOrWhiteSpace(request.Reason)) return Results.BadRequest(new { message = "Gelecekte bir randevu zamanı ve açıklama gerekli." });
            if (!await db.CustomerVehicles.AnyAsync(x => x.CustomerId == request.CustomerId && x.VehicleId == request.VehicleId)) return Results.BadRequest(new { message = "Müşteri ile araç eşleşmiyor." });
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == scope.TenantId);
            if (business is null) return Results.NotFound();
            var check = await AppointmentAvailability.CheckAsync(db, business.Id, business, request.StartsAt, request.VehicleId);
            if (!check.Available)
                return Results.Conflict(new { code = "appointment_slot_full", message = AppointmentAvailability.AlternativeMessage(check.Alternatives), alternatives = check.Alternatives });
            var appointment = new Appointment { CustomerId = request.CustomerId, VehicleId = request.VehicleId, StartsAt = check.Slot!.StartsAt, Reason = request.Reason.Trim() };
            db.Appointments.Add(appointment);
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("appointment", appointment.TenantId, appointment.VehicleId));
            return Results.Created($"/api/v1/appointments/{appointment.Id}", new { appointment.Id, appointment.StartsAt, appointment.Status });
        });

        shop.MapPatch("/appointments/{id:guid}", async (Guid id, AppointmentStatusRequest request, AppDbContext db) =>
        {
            if (request.Status is not ("Scheduled" or "Arrived" or "Cancelled" or "NoShow")) return Results.BadRequest(new { message = "Randevu durumu geçersiz." });
            var appointment = await db.Appointments.SingleOrDefaultAsync(x => x.Id == id);
            if (appointment is null) return Results.NotFound();
            if (request.Status == "Scheduled" && appointment.Status != "Scheduled")
            {
                var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == appointment.TenantId);
                if (business is null) return Results.NotFound();
                var check = await AppointmentAvailability.CheckAsync(db, business.Id, business, appointment.StartsAt, appointment.VehicleId);
                if (!check.Available) return Results.Conflict(new { code = "appointment_slot_full", message = AppointmentAvailability.AlternativeMessage(check.Alternatives), alternatives = check.Alternatives });
            }
            appointment.Status = request.Status;
            await db.SaveChangesAsync();
            return Results.Ok(new { appointment.Id, appointment.Status });
        });

        // Accepting an appointment opens the actual work order, so the shop does not re-enter
        // the same customer and vehicle in the intake form. Repeating the call returns the
        // already linked order instead of creating a duplicate.
        shop.MapPost("/appointments/{id:guid}/convert-to-work-order", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var appointment = await db.Appointments.SingleOrDefaultAsync(x => x.Id == id);
            if (appointment is null) return Results.NotFound();
            if (appointment.WorkOrderId is Guid existingId)
            {
                var existing = await db.WorkOrders.AsNoTracking().SingleOrDefaultAsync(x => x.Id == existingId);
                await tx.RollbackAsync();
                return existing is null
                    ? Results.Conflict(new { message = "Randevuya bağlı iş emri bulunamadı." })
                    : Results.Ok(new { id = existing.Id, number = existing.Number, duplicate = true });
            }
            if (appointment.Status is "Cancelled" or "NoShow")
                return Results.Conflict(new { message = "İptal edilen veya gelinmeyen randevu iş emrine dönüştürülemez." });
            if (!await db.CustomerVehicles.AnyAsync(x => x.CustomerId == appointment.CustomerId && x.VehicleId == appointment.VehicleId))
                return Results.BadRequest(new { message = "Randevudaki müşteri ve araç eşleşmesi artık kayıtlı değil." });

            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var singleUserPlan = SubscriptionPlans.MaxUsersFor(subscription?.PlanCode) == 1
                || await db.Memberships.CountAsync(x => x.IsActive) == 1;
            var order = new WorkOrder
            {
                Number = await WorkOrderNumbering.NextAsync(db, scope.TenantId),
                BranchId = appointment.BranchId,
                CustomerId = appointment.CustomerId,
                VehicleId = appointment.VehicleId,
                AssignedUserId = singleUserPlan ? scope.UserId : null,
                CustomerComplaint = string.IsNullOrWhiteSpace(appointment.Reason) ? "Randevu ile kabul" : appointment.Reason.Trim()
            };
            db.WorkOrders.Add(order);
            db.WorkOrderStatusChanges.Add(new WorkOrderStatusChange { WorkOrderId = order.Id, ToStatus = WorkOrderStatus.Received, Note = "Randevudan iş emri oluşturuldu." });
            var localStart = TimeZoneInfo.ConvertTime(appointment.StartsAt, TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul"));
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "WorkOrder", EntityId = order.Id,
                FieldName = "Status", AfterValue = WorkOrderStatus.Received.ToString(),
                Reason = $"Randevu {localStart:dd.MM.yyyy HH:mm} iş emrine dönüştürüldü."
            });
            appointment.WorkOrderId = order.Id;
            appointment.Status = "Arrived";
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/v1/work-orders/{order.Id}", new { id = order.Id, order.Number, appointmentId = appointment.Id, duplicate = false });
        });

        shop.MapGet("/cash-entries", async (DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var q = db.CashEntries.AsNoTracking();
            if (from.HasValue) q = q.Where(x => x.EntryDate >= from.Value);
            if (to.HasValue) q = q.Where(x => x.EntryDate <= to.Value);
            var rows = await q.OrderByDescending(x => x.EntryDate).ThenByDescending(x => x.CreatedAt).Take(250).ToListAsync();
            var orderIds = rows.Where(x => x.WorkOrderId.HasValue).Select(x => x.WorkOrderId!.Value).Distinct().ToList();
            var orders = await (from workOrder in db.WorkOrders.AsNoTracking()
                                join customer in db.Customers.AsNoTracking() on workOrder.CustomerId equals customer.Id
                                join vehicle in db.Vehicles.AsNoTracking() on workOrder.VehicleId equals vehicle.Id
                                where orderIds.Contains(workOrder.Id)
                                select new { workOrder.Id, workOrder.Number, customer = customer.CompanyName ?? (customer.LastName == "" ? customer.FirstName : customer.FirstName + " " + customer.LastName), vehicle.Plate }).ToListAsync();
            return Results.Ok(rows.Select(x =>
            {
                var related = orders.FirstOrDefault(o => o.Id == x.WorkOrderId);
                return new
                {
                    x.Id, x.Type, x.Category, x.Description, x.Amount, x.EntryDate, x.WorkOrderId, x.SourceKey, x.PaymentMethod,
                    paymentMethodLabel = PaymentMethods.LabelOf(x.PaymentMethod),
                    workOrderNumber = related?.Number, customerName = related?.customer, vehiclePlate = related?.Plate,
                    automatic = x.SourceKey is not null
                };
            }));
        }).RequireAuthorization("Finance");

        shop.MapPost("/cash-entries", async (CashEntryRequest request, AppDbContext db) =>
        {
            if (request.Type is not ("Income" or "Expense") || request.Amount <= 0 || string.IsNullOrWhiteSpace(request.Category))
                return Results.BadRequest(new { message = "Tür, kategori ve sıfırdan büyük tutar girin." });
            if (request.PaymentMethod is not null && !PaymentMethods.IsValid(request.PaymentMethod))
                return Results.BadRequest(new { message = "Geçerli bir ödeme yöntemi seçin." });
            if (request.WorkOrderId.HasValue && !await db.WorkOrders.AnyAsync(x => x.Id == request.WorkOrderId.Value)) return Results.BadRequest(new { message = "İş emri bulunamadı." });
            var entry = new CashEntry { Type = request.Type, Category = request.Category.Trim(), Description = request.Description.Trim(), Amount = request.Amount, EntryDate = request.EntryDate ?? LocalDate(DateTimeOffset.UtcNow), WorkOrderId = request.WorkOrderId, PaymentMethod = request.PaymentMethod };
            db.CashEntries.Add(entry);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/cash-entries/{entry.Id}", entry);
        }).RequireAuthorization("Finance");

        // End-of-day report: expected drawer amounts per payment method for one day plus the
        // snapshot of the closing, if the day has already been counted and closed.
        shop.MapGet("/cash-entries/day-close", async (DateOnly? date, AppDbContext db, TenantScope scope) =>
        {
            if (scope.OperationBranchId is not Guid branchId) return Results.BadRequest(new { message = "Önce bir şube seçin." });
            return Results.Ok(await BuildCashDayReportAsync(db, date ?? LocalDate(DateTimeOffset.UtcNow), branchId));
        }).RequireAuthorization("Finance");

        shop.MapPost("/cash-entries/day-close", async (CashDayCloseRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (request.CountedCash < 0) return Results.BadRequest(new { message = "Sayılan nakit negatif olamaz." });
            if (scope.OperationBranchId is not Guid branchId) return Results.BadRequest(new { message = "Önce bir şube seçin." });
            var day = request.Date ?? LocalDate(DateTimeOffset.UtcNow);
            if (await db.CashDayClosings.AnyAsync(x => x.ClosingDate == day && x.BranchId == branchId))
                return Results.Conflict(new { message = "Bu şube için gün kapanışı zaten yapıldı. Önce mevcut kapanışı açın." });
            var report = await BuildCashDayReportAsync(db, day, branchId);
            var closing = new CashDayClosing
            {
                BranchId = branchId,
                ClosingDate = day,
                ExpectedCash = report.ExpectedCash,
                ExpectedCard = report.ExpectedCard,
                ExpectedTransfer = report.ExpectedTransfer,
                ExpectedOther = report.ExpectedOther,
                ExpectedUnspecified = report.ExpectedUnspecified,
                CountedCash = request.CountedCash,
                Difference = request.CountedCash - report.ExpectedCash,
                Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim()
            };
            db.CashDayClosings.Add(closing);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "CashDayClosing", EntityId = closing.Id,
                FieldName = "DayClose", AfterValue = $"{day:yyyy-MM-dd}: sayılan {request.CountedCash:N2}, beklenen {report.ExpectedCash:N2}",
                Reason = closing.Note ?? "Gün sonu kapanışı yapıldı."
            });
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/cash-entries/day-close/{closing.Id}", await BuildCashDayReportAsync(db, day, branchId));
        }).RequireAuthorization("Finance");

        shop.MapGet("/cash-entries/day-closings", async (int? take, AppDbContext db, TenantScope scope) =>
        {
            var query = db.CashDayClosings.AsNoTracking();
            if (scope.OperationBranchId is Guid branchId) query = query.Where(x => x.BranchId == branchId);
            var rows = await query.OrderByDescending(x => x.ClosingDate).Take(Math.Clamp(take ?? 12, 1, 60)).ToListAsync();
            return Results.Ok(rows.Select(ToCashDayClosingDto));
        }).RequireAuthorization("Finance");

        // Reopening is owner-only and audited: a closed day is a financial record.
        shop.MapDelete("/cash-entries/day-close/{id:guid}", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            var closing = await db.CashDayClosings.SingleOrDefaultAsync(x => x.Id == id);
            if (closing is null) return Results.NotFound();
            if (scope.OperationBranchId is Guid branchId && closing.BranchId != branchId) return Results.NotFound();
            db.CashDayClosings.Remove(closing);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "CashDayClosing", EntityId = closing.Id,
                FieldName = "DayCloseReopened", BeforeValue = $"{closing.ClosingDate:yyyy-MM-dd}: sayılan {closing.CountedCash:N2}, fark {closing.Difference:N2}",
                Reason = "Gün sonu kapanışı yeniden açıldı."
            });
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Owner");

        shop.MapGet("/reports/operations", async (DateOnly? from, DateOnly? to, AppDbContext db, TenantScope scope) =>
        {
            var today = LocalDate(DateTimeOffset.UtcNow);
            var start = from ?? new DateOnly(today.Year, today.Month, 1);
            var end = to ?? today;
            var entries = await db.CashEntries.Where(x => x.EntryDate >= start && x.EntryDate <= end).GroupBy(x => x.Type)
                .Select(g => new { type = g.Key, total = g.Sum(x => x.Amount), count = g.Count() }).ToListAsync();
            var orders = await db.WorkOrders.Where(x => x.OpenedAt >= LocalStart(start) && x.OpenedAt < LocalStart(end.AddDays(1)))
                .GroupBy(x => x.Status).Select(g => new { status = g.Key.ToString(), count = g.Count() }).ToListAsync();
            var lowStock = scope.BranchId is Guid reportBranch
                ? await (from part in db.InventoryParts
                         join stock in db.BranchStocks.Where(s => s.BranchId == reportBranch) on part.Id equals stock.PartId into stocks
                         from stock in stocks.DefaultIfEmpty()
                         where (stock == null ? 0m : stock.QuantityOnHand) <= part.ReorderLevel
                         orderby part.Name
                         select new { part.Sku, part.Name, QuantityOnHand = stock == null ? 0m : stock.QuantityOnHand, part.ReorderLevel }).ToListAsync()
                : await db.InventoryParts.Where(x => x.QuantityOnHand <= x.ReorderLevel).Select(x => new { x.Sku, x.Name, x.QuantityOnHand, x.ReorderLevel }).ToListAsync();
            return Results.Ok(new { from = start, to = end, cash = entries, workOrders = orders, lowStock });
        }).RequireAuthorization("Finance");

        shop.MapGet("/billing", async (AppDbContext db) =>
        {
            var subscription = await db.Subscriptions.OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (subscription is null) return Results.NotFound();
            var now = DateTimeOffset.UtcNow;
            var invoiceRows = await db.Invoices.AsNoTracking().OrderByDescending(x => x.DueAt).Take(48)
                .Select(x => new { x.Id, x.Number, x.BillingPeriodId, x.Amount, x.Currency, x.PlanCode, status = x.Status.ToString(), x.IssuedAt, x.DueAt }).ToListAsync();
            var invoiceIds = invoiceRows.Select(x => x.Id).ToList();
            var payments = await db.Payments.AsNoTracking().Where(x => invoiceIds.Contains(x.InvoiceId)).ToListAsync();
            var paymentIds = payments.Select(x => x.Id).ToList();
            var attempts = await db.PaymentAttempts.AsNoTracking().Where(x => paymentIds.Contains(x.PaymentId)).OrderByDescending(x => x.AttemptNumber).ToListAsync();
            var periods = await db.BillingPeriods.AsNoTracking().Where(x => x.SubscriptionId == subscription.Id).ToDictionaryAsync(x => x.Id);
            var invoices = invoiceRows.Select(invoice =>
            {
                var payment = payments.FirstOrDefault(x => x.InvoiceId == invoice.Id);
                var attempt = payment is null ? null : attempts.FirstOrDefault(x => x.PaymentId == payment.Id);
                return new { invoice.Id, invoice.Number, invoice.Amount, invoice.Currency, invoice.status, invoice.PlanCode, invoice.IssuedAt, invoice.DueAt, paymentStatus = payment?.Status.ToString(), checkoutUrl = attempt?.CheckoutUrl };
            }).ToList();

            var billingCycle = SubscriptionPlans.NormalizeCycle(subscription.BillingCycle);
            var periodPrice = subscription.MonthlyPrice;
            var monthlyEquivalent = SubscriptionPlans.MonthlyEquivalent(periodPrice, billingCycle);
            var pendingChange = PendingPlanChange(subscription);
            var today = LocalDate(now);
            var latestPeriodEnd = periods.Count == 0 ? (DateOnly?)null : periods.Values.Max(x => x.EndsOn);
            var currentPeriodEnd = SubscriptionSchedule.CurrentPeriodEnd(subscription, today, latestPeriodEnd);

            // The schedule shows the free trial, issued invoices and only the next forecast period.
            // Forecasts beyond the next period are intentionally omitted so the list stays readable.
            var schedule = new List<BillingScheduleRow>();
            var currentPlanName = SubscriptionPlans.NameOf(subscription.PlanCode) ?? "Abonelik";
            var trialStart = LocalDate(subscription.TrialStartsAt);
            var trialEnd = LocalDate(subscription.TrialEndsAt);
            schedule.Add(new BillingScheduleRow(
                "trial", "trial", null, null, subscription.PlanCode, currentPlanName,
                trialStart, trialEnd, null, 0m, subscription.Currency,
                "Trial", "Deneme", true, null, trialStart));

            var orderedInvoices = invoiceRows.OrderBy(x => x.DueAt).ToList();
            foreach (var invoice in orderedInvoices)
            {
                var period = periods.GetValueOrDefault(invoice.BillingPeriodId);
                var invoicePlanCode = string.IsNullOrWhiteSpace(invoice.PlanCode) ? subscription.PlanCode : invoice.PlanCode;
                var overdue = invoice.status == "Open" && invoice.DueAt < now;
                var invoicePayment = payments.FirstOrDefault(x => x.InvoiceId == invoice.Id);
                var invoiceAttempt = invoicePayment is null ? null : attempts.FirstOrDefault(x => x.PaymentId == invoicePayment.Id);
                schedule.Add(new BillingScheduleRow(
                    $"invoice:{invoice.Id}", "invoice", invoice.Id, invoice.Number, invoicePlanCode,
                    SubscriptionPlans.NameOf(invoicePlanCode) ?? currentPlanName,
                    period?.StartsOn, period?.EndsOn, invoice.DueAt, invoice.Amount, invoice.Currency,
                    invoice.status, invoice.status switch
                    {
                        "Paid" => "Ödendi",
                        "Void" => "İptal",
                        "Uncollectible" => "Tahsil edilemedi",
                        "Draft" => "Taslak",
                        _ => overdue ? "Gecikmiş" : "Ödenecek"
                    }, false, invoiceAttempt?.CheckoutUrl,
                    period?.StartsOn ?? LocalDate(invoice.DueAt)));
            }

            if (subscription.Status != SubscriptionStatus.Cancelled && subscription.MonthlyPrice > 0)
            {
                var lastInvoice = orderedInvoices.LastOrDefault();
                var lastPeriod = lastInvoice is null ? null : periods.GetValueOrDefault(lastInvoice.BillingPeriodId);
                var next = lastInvoice is null
                    ? SubscriptionSchedule.FirstPeriod(subscription)
                    : SubscriptionSchedule.NextPeriod(subscription, lastPeriod?.EndsOn ?? LocalDate(lastInvoice.DueAt));
                var pendingApplies = pendingChange is not null && pendingChange.EffectiveOn <= next.Start;
                var upcomingPlanCode = pendingApplies ? pendingChange!.PlanCode : subscription.PlanCode;
                var upcomingPlanName = pendingApplies ? pendingChange!.PlanName ?? currentPlanName : currentPlanName;
                var upcomingCycle = pendingApplies ? pendingChange!.BillingCycle : billingCycle;
                var upcomingAmount = pendingApplies
                    ? pendingChange!.PeriodPrice
                    : lastInvoice is null
                        ? SubscriptionSchedule.FirstPeriodAmount(subscription, next.Start, next.End)
                        : subscription.MonthlyPrice;
                var upcomingEnd = pendingApplies
                    ? (upcomingCycle == "Yearly" ? next.Start.AddYears(1) : SubscriptionSchedule.NextFifth(next.Start))
                    : next.End;
                var upcomingDue = upcomingCycle == "Yearly" ? next.Start : upcomingEnd;
                schedule.Add(new BillingScheduleRow(
                    $"upcoming:{next.Start:yyyyMMdd}", "upcoming", null, null, upcomingPlanCode, upcomingPlanName,
                    next.Start, upcomingEnd, SubscriptionSchedule.EndOfIstanbulDay(upcomingDue), upcomingAmount, subscription.Currency,
                    "Upcoming", "Planlandı", upcomingAmount <= 0, null, next.Start));
            }

            var orderedSchedule = schedule
                .OrderByDescending(x => x.SortDate)
                .ThenByDescending(x => x.DueAt ?? DateTimeOffset.MinValue)
                .ToList();

            return Results.Ok(new
            {
                subscription.Status, subscription.PlanCode, planName = currentPlanName,
                billingCycle, billingCycleLabel = SubscriptionPlans.CycleLabel(billingCycle),
                subscription.BaseMonthlyPrice, subscription.MonthlyPrice,
                basePeriodPrice = subscription.BaseMonthlyPrice, periodPrice, monthlyEquivalent,
                planFeatures = SubscriptionPlans.FeaturesFor(subscription.PlanCode),
                maxUsers = SubscriptionPlans.MaxUsersFor(subscription.PlanCode),
                subscription.Currency,
                subscription.TrialStartsAt, subscription.TrialEndsAt, renewalDay = 5, graceDays = 3,
                currentPeriodEnd, pendingChange,
                plans = SubscriptionPlans.All, invoices, schedule = orderedSchedule
            });
        }).RequireAuthorization("Finance");

        shop.MapPost("/billing/plan", async (ChangePlanRequest request, AppDbContext db, TenantScope scope) =>
        {
            var plan = SubscriptionPlans.Find(request.PlanCode);
            if (plan is null) return Results.BadRequest(new { message = "Seçilen abonelik planı geçersiz." });
            var subscription = await db.Subscriptions.OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (subscription is null) return Results.NotFound();
            if (subscription.Status == SubscriptionStatus.Cancelled)
                return Results.Conflict(new { message = "İptal edilmiş aboneliğin planı değiştirilemez." });

            var previousPlan = subscription.PlanCode;
            var previousCycle = SubscriptionPlans.NormalizeCycle(subscription.BillingCycle);
            var requestedCycle = SubscriptionPlans.NormalizeCycle(request.BillingCycle ?? previousCycle);
            var planChanged = !string.Equals(previousPlan, plan.Code, StringComparison.OrdinalIgnoreCase);
            var cycleChanged = !string.Equals(previousCycle, requestedCycle, StringComparison.OrdinalIgnoreCase);
            var today = LocalDate(DateTimeOffset.UtcNow);
            var latestPeriodEnd = await db.BillingPeriods.Where(x => x.SubscriptionId == subscription.Id)
                .OrderByDescending(x => x.EndsOn).Select(x => (DateOnly?)x.EndsOn).FirstOrDefaultAsync();
            var currentPeriodEnd = SubscriptionSchedule.CurrentPeriodEnd(subscription, today, latestPeriodEnd);

            // Submitting the current plan/cycle is how a scheduled change is cancelled.
            if (!planChanged && !cycleChanged)
            {
                if (subscription.PendingPlanCode is null)
                {
                    return Results.Ok(new
                    {
                        subscription.PlanCode, planName = SubscriptionPlans.NameOf(subscription.PlanCode),
                        billingCycle = previousCycle, billingCycleLabel = SubscriptionPlans.CycleLabel(previousCycle),
                        basePeriodPrice = subscription.BaseMonthlyPrice, periodPrice = subscription.MonthlyPrice,
                        monthlyEquivalent = SubscriptionPlans.MonthlyEquivalent(subscription.MonthlyPrice, previousCycle),
                        subscription.Currency, currentPeriodEnd,
                        pendingChange = (PendingPlanChangeDto?)null,
                        message = "Abonelik planı değişmedi."
                    });
                }

                var cancelledPlan = subscription.PendingPlanCode;
                var cancelledCycle = SubscriptionPlans.NormalizeCycle(subscription.PendingBillingCycle);
                subscription.PendingPlanCode = null;
                subscription.PendingBillingCycle = null;
                subscription.PendingBaseMonthlyPrice = null;
                subscription.PendingMonthlyPrice = null;
                subscription.PendingEffectiveOn = null;
                db.AuditEvents.Add(new AuditEvent
                {
                    TenantId = scope.TenantId,
                    UserId = scope.UserId,
                    EntityType = "Subscription",
                    EntityId = subscription.Id,
                    FieldName = "PendingPlan",
                    BeforeValue = $"{cancelledPlan}/{cancelledCycle}",
                    AfterValue = "İptal",
                    Reason = "İşletme planlanan plan değişikliğini iptal etti."
                });
                await db.SaveChangesAsync();
                return Results.Ok(new
                {
                    subscription.PlanCode, planName = SubscriptionPlans.NameOf(subscription.PlanCode),
                    billingCycle = previousCycle, billingCycleLabel = SubscriptionPlans.CycleLabel(previousCycle),
                    basePeriodPrice = subscription.BaseMonthlyPrice, periodPrice = subscription.MonthlyPrice,
                    monthlyEquivalent = SubscriptionPlans.MonthlyEquivalent(subscription.MonthlyPrice, previousCycle),
                    subscription.Currency, currentPeriodEnd,
                    pendingChange = (PendingPlanChangeDto?)null,
                    message = "Planlanan değişiklik iptal edildi."
                });
            }

            if (planChanged && SubscriptionPlans.MaxUsersFor(plan.Code) is int maxUsers)
            {
                var activeUsers = await db.Memberships.CountAsync(x => x.IsActive);
                if (activeUsers > maxUsers)
                    return Results.Conflict(new { message = $"{plan.Name} planı en fazla {maxUsers} kullanıcıya izin veriyor. Planı düşürmeden önce {activeUsers - maxUsers} ekip üyesinin erişimini kaldırın." });
            }

            // Keep the absolute monthly special discount the platform granted when the business
            // was created. It is scaled to 12 months when moving to a yearly period, so a
            // negotiated monthly discount is not silently lost on a plan or period change.
            var previousBase = subscription.BaseMonthlyPrice > 0
                ? subscription.BaseMonthlyPrice
                : SubscriptionPlans.PriceFor(previousPlan, previousCycle);
            var discountPeriod = Math.Max(0m, previousBase - subscription.MonthlyPrice);
            var discountMonthly = previousCycle == "Yearly" ? discountPeriod / 12m : discountPeriod;
            var newBase = SubscriptionPlans.PriceFor(plan.Code, requestedCycle);
            var newDiscount = discountMonthly * (requestedCycle == "Yearly" ? 12m : 1m);
            var newPrice = Math.Round(Math.Max(0m, newBase - newDiscount), 2, MidpointRounding.AwayFromZero);

            var currentMonthly = SubscriptionPlans.MonthlyEquivalent(subscription.MonthlyPrice, previousCycle);
            var newMonthly = SubscriptionPlans.MonthlyEquivalent(newPrice, requestedCycle);
            var downgrade = planChanged
                && (SubscriptionPlans.RankOf(plan.Code) < SubscriptionPlans.RankOf(previousPlan) || newMonthly < currentMonthly - 0.01m);
            var defer = cycleChanged || downgrade;
            var inTrial = today < SubscriptionSchedule.TrialEnd(subscription);
            var hadPending = subscription.PendingPlanCode is not null;

            if (defer && !inTrial)
            {
                subscription.PendingPlanCode = plan.Code;
                subscription.PendingBillingCycle = requestedCycle;
                subscription.PendingBaseMonthlyPrice = newBase;
                subscription.PendingMonthlyPrice = newPrice;
                subscription.PendingEffectiveOn = currentPeriodEnd;
                db.AuditEvents.Add(new AuditEvent
                {
                    TenantId = scope.TenantId,
                    UserId = scope.UserId,
                    EntityType = "Subscription",
                    EntityId = subscription.Id,
                    FieldName = "PlanChangeScheduled",
                    BeforeValue = $"{previousPlan}/{previousCycle}",
                    AfterValue = $"{plan.Code}/{requestedCycle}@{currentPeriodEnd:yyyy-MM-dd}",
                    Reason = "Plan düşürme veya fatura dönemi değişikliği mevcut dönem sonuna ertelendi."
                });
                await db.SaveChangesAsync();
                return Results.Ok(new
                {
                    subscription.PlanCode, planName = SubscriptionPlans.NameOf(subscription.PlanCode),
                    billingCycle = previousCycle, billingCycleLabel = SubscriptionPlans.CycleLabel(previousCycle),
                    basePeriodPrice = subscription.BaseMonthlyPrice, periodPrice = subscription.MonthlyPrice,
                    monthlyEquivalent = SubscriptionPlans.MonthlyEquivalent(subscription.MonthlyPrice, previousCycle),
                    subscription.Currency, currentPeriodEnd,
                    pendingChange = PendingPlanChange(subscription),
                    message = $"Plan değişikliği {currentPeriodEnd:dd.MM.yyyy} tarihinden itibaren geçerli olacak. Mevcut {SubscriptionPlans.NameOf(subscription.PlanCode)} planınız dönem sonuna kadar korunur."
                });
            }

            // Upgrades without a cycle change, and changes during the trial, take effect now.
            // Any previously scheduled downgrade is superseded and cleared.
            subscription.PlanCode = plan.Code;
            subscription.BillingCycle = requestedCycle;
            subscription.BaseMonthlyPrice = newBase;
            subscription.MonthlyPrice = newPrice;
            subscription.PendingPlanCode = null;
            subscription.PendingBillingCycle = null;
            subscription.PendingBaseMonthlyPrice = null;
            subscription.PendingMonthlyPrice = null;
            subscription.PendingEffectiveOn = null;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId,
                UserId = scope.UserId,
                EntityType = "Subscription",
                EntityId = subscription.Id,
                FieldName = "Plan",
                BeforeValue = $"{previousPlan}/{previousCycle}",
                AfterValue = $"{plan.Code}/{requestedCycle}",
                Reason = hadPending
                    ? "İşletme planlanan düşürme talebini iptal ederek planı değiştirdi."
                    : "İşletme abonelik planını veya fatura dönemini değiştirdi."
            });
            await db.SaveChangesAsync();

            var cycle = SubscriptionPlans.NormalizeCycle(subscription.BillingCycle);
            return Results.Ok(new
            {
                subscription.PlanCode, planName = SubscriptionPlans.NameOf(subscription.PlanCode),
                billingCycle = cycle, billingCycleLabel = SubscriptionPlans.CycleLabel(cycle),
                basePeriodPrice = subscription.BaseMonthlyPrice, periodPrice = subscription.MonthlyPrice,
                monthlyEquivalent = SubscriptionPlans.MonthlyEquivalent(subscription.MonthlyPrice, cycle),
                subscription.Currency, currentPeriodEnd,
                pendingChange = (PendingPlanChangeDto?)null,
                message = "Abonelik planı güncellendi."
            });
        }).RequireAuthorization("Manager");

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

    private static PendingPlanChangeDto? PendingPlanChange(Subscription subscription)
    {
        if (string.IsNullOrWhiteSpace(subscription.PendingPlanCode) || subscription.PendingEffectiveOn is null) return null;
        var cycle = SubscriptionPlans.NormalizeCycle(subscription.PendingBillingCycle);
        var price = subscription.PendingMonthlyPrice ?? subscription.MonthlyPrice;
        var basePrice = subscription.PendingBaseMonthlyPrice ?? price;
        var effectiveOn = subscription.PendingEffectiveOn.Value;
        return new PendingPlanChangeDto(
            subscription.PendingPlanCode,
            SubscriptionPlans.NameOf(subscription.PendingPlanCode),
            cycle,
            SubscriptionPlans.CycleLabel(cycle),
            basePrice,
            price,
            SubscriptionPlans.MonthlyEquivalent(price, cycle),
            effectiveOn,
            $"Plan değişikliği {effectiveOn:dd.MM.yyyy} tarihinden itibaren geçerli olacak.");
    }

    private static string? NormalizeBarcode(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static bool IsPackageUnit(string? unit) =>
        !string.IsNullOrWhiteSpace(unit) &&
        (unit.Contains("kutu", StringComparison.OrdinalIgnoreCase) || unit.Contains("paket", StringComparison.OrdinalIgnoreCase));

    private static bool TryNormalizePartFields(
        string? skuInput,
        string? nameInput,
        string? sizeInput,
        string? unitInput,
        int? unitsPerPackage,
        out string sku,
        out string name,
        out string? size,
        out string? unit,
        out int? packageCount,
        out string? error)
    {
        sku = (skuInput ?? "").Trim().ToUpperInvariant();
        name = (nameInput ?? "").Trim();
        size = string.IsNullOrWhiteSpace(sizeInput) ? null : sizeInput.Trim();
        unit = string.IsNullOrWhiteSpace(unitInput) ? null : unitInput.Trim();
        packageCount = null;
        error = null;

        if (sku.Length is 0 or > 60) { error = "Stok kodu 1–60 karakter olmalı."; return false; }
        if (name.Length is 0 or > 200) { error = "Parça adı 1–200 karakter olmalı."; return false; }
        if (size is { Length: > 60 }) { error = "Boyut en fazla 60 karakter olabilir."; return false; }
        if (unit is { Length: > 30 }) { error = "Birim en fazla 30 karakter olabilir."; return false; }
        if (unitsPerPackage is < 1 or > 100000) { error = "Paket içi adet 1–100.000 arasında olmalı."; return false; }
        if (IsPackageUnit(unit))
        {
            if (unitsPerPackage is null) { error = "Kutu veya paket biriminde içindeki adet girilmelidir."; return false; }
            packageCount = unitsPerPackage;
        }
        return true;
    }

    private static async Task<Dictionary<Guid, decimal>> BranchQuantitiesAsync(AppDbContext db, Guid? branchId, IEnumerable<Guid> partIds)
    {
        if (branchId is not Guid branch) return [];
        var ids = partIds.Distinct().ToList();
        if (ids.Count == 0) return [];
        return await db.BranchStocks.AsNoTracking()
            .Where(x => x.BranchId == branch && ids.Contains(x.PartId))
            .ToDictionaryAsync(x => x.PartId, x => x.QuantityOnHand);
    }

    private static async Task<Dictionary<Guid, decimal>> BranchPricesAsync(AppDbContext db, Guid? branchId, IEnumerable<Guid> partIds)
    {
        if (branchId is not Guid branch) return [];
        var ids = partIds.Distinct().ToList();
        if (ids.Count == 0) return [];
        return await db.BranchPartPrices.AsNoTracking()
            .Where(x => x.BranchId == branch && ids.Contains(x.PartId))
            .ToDictionaryAsync(x => x.PartId, x => x.SalePrice);
    }

    private static InventoryPartDto ToInventoryPartDto(InventoryPart part, string? supplierName = null) =>
        new(part.Id, part.Sku, part.Barcode, part.Name, part.Size, part.Unit, part.UnitsPerPackage, part.QuantityOnHand, part.ReorderLevel, part.CostPrice, part.SalePrice, part.SupplierId, supplierName);

    private static string? ValidateSupplier(SupplierRequest request)
    {
        var name = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name) || name.Length > 160) return "Tedarikçi adı 1–160 karakter olmalıdır.";
        if ((request.Phone?.Trim().Length ?? 0) > 32) return "Telefon en fazla 32 karakter olabilir.";
        if ((request.Email?.Trim().Length ?? 0) > 160) return "E-posta en fazla 160 karakter olabilir.";
        if (!string.IsNullOrWhiteSpace(request.Email) && !AuthEndpoints.IsValidEmail(request.Email.Trim())) return "E-posta adresi geçersiz.";
        if ((request.Notes?.Trim().Length ?? 0) > 500) return "Not en fazla 500 karakter olabilir.";
        return null;
    }

    private static string? TrimmedOrNull(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static async Task<CashDayReport> BuildCashDayReportAsync(AppDbContext db, DateOnly day, Guid branchId)
    {
        var entries = await db.CashEntries.AsNoTracking().Where(x => x.EntryDate == day && x.BranchId == branchId)
            .Select(x => new { x.Type, x.Amount, x.PaymentMethod }).ToListAsync();
        var byMethod = entries.GroupBy(x => PaymentMethods.Normalize(x.PaymentMethod))
            .Select(g => new CashMethodTotalDto(
                g.Key, PaymentMethods.LabelOf(g.Key),
                g.Where(x => x.Type == "Income").Sum(x => x.Amount),
                g.Where(x => x.Type == "Expense").Sum(x => x.Amount),
                g.Sum(x => x.Type == "Income" ? x.Amount : -x.Amount)))
            .OrderBy(x => x.Method == PaymentMethods.Cash ? 0 : x.Method == PaymentMethods.Card ? 1 : x.Method == PaymentMethods.Transfer ? 2 : x.Method == PaymentMethods.Other ? 3 : 4)
            .ToList();
        decimal Net(string method) => byMethod.FirstOrDefault(x => x.Method == method)?.Net ?? 0;
        var closing = await db.CashDayClosings.AsNoTracking().SingleOrDefaultAsync(x => x.ClosingDate == day && x.BranchId == branchId);
        return new CashDayReport(day, byMethod, Net(PaymentMethods.Cash), Net(PaymentMethods.Card), Net(PaymentMethods.Transfer),
            Net(PaymentMethods.Other), Net(PaymentMethods.Unspecified), byMethod.Sum(x => x.Net), entries.Count,
            closing is null ? null : ToCashDayClosingDto(closing));
    }

    private static CashDayClosingDto ToCashDayClosingDto(CashDayClosing x) =>
        new(x.Id, x.ClosingDate, x.ExpectedCash, x.ExpectedCard, x.ExpectedTransfer, x.ExpectedOther, x.ExpectedUnspecified, x.CountedCash, x.Difference, x.Note, x.ClosedAt);

    private static DateOnly LocalDate(DateTimeOffset value) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(value, TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul")).DateTime);
    private static DateTimeOffset LocalStart(DateOnly date)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");
        var local = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        return new DateTimeOffset(local, zone.GetUtcOffset(local)).ToUniversalTime();
    }
}

public sealed record InventoryPartDto(Guid Id, string Sku, string? Barcode, string Name, string? Size, string? Unit, int? UnitsPerPackage, decimal QuantityOnHand, decimal ReorderLevel, decimal CostPrice, decimal SalePrice, Guid? SupplierId = null, string? SupplierName = null);
public sealed record InventoryCatalogDto(Guid Id, string Sku, string? Barcode, string Name, string? Size, string? Unit, int? UnitsPerPackage, decimal QuantityOnHand, decimal SalePrice);
public sealed record InventoryPartRequest(string Sku, string Name, string? Unit, decimal InitialQuantity, decimal ReorderLevel, decimal CostPrice, decimal SalePrice, string? Barcode = null, string? Size = null, int? UnitsPerPackage = null, Guid? SupplierId = null);
public sealed record InventoryPartUpdateRequest(string Sku, string Name, string? Unit, decimal ReorderLevel, decimal CostPrice, decimal SalePrice, string? Barcode = null, string? Size = null, int? UnitsPerPackage = null, Guid? SupplierId = null, List<BranchPriceRequest>? BranchPrices = null);
public sealed record BranchPriceRequest(Guid BranchId, decimal SalePrice);
public sealed record BranchPriceDto(Guid BranchId, string BranchName, decimal SalePrice, bool IsOverride);
public sealed record SupplierRequest(string? Name, string? Phone, string? Email, string? Notes);
public sealed record SupplierDto(Guid Id, string Name, string? Phone, string? Email, string? Notes, int PartCount);
public sealed record PurchaseSuggestionDto(Guid PartId, string Sku, string Name, string? Size, string? Unit, decimal QuantityOnHand, decimal ReorderLevel, int SuggestedQuantity, decimal CostPrice, decimal EstimatedCost, Guid? SupplierId, string? SupplierName);
public sealed record PurchaseSuggestionReportDto(List<PurchaseSuggestionDto> Items, int ItemCount, decimal EstimatedCost);
public sealed record StockAdjustmentRequest(decimal QuantityDelta, string Reason, string IdempotencyKey);
public sealed record StockReceiptRequest(string IdempotencyKey, List<StockReceiptLineRequest> Lines, string? SupplierName, string? Reference);
public sealed record StockReceiptLineRequest(Guid PartId, decimal Quantity);
public sealed record ChangePlanRequest(string? PlanCode, string? BillingCycle = null);
public sealed record PendingPlanChangeDto(
    string PlanCode, string? PlanName, string BillingCycle, string BillingCycleLabel,
    decimal BasePeriodPrice, decimal PeriodPrice, decimal MonthlyEquivalent,
    DateOnly EffectiveOn, string Message);
public sealed record BillingScheduleRow(
    string Key, string Kind, Guid? InvoiceId, string? Number, string PlanCode, string PlanName,
    DateOnly? PeriodStart, DateOnly? PeriodEnd, DateTimeOffset? DueAt, decimal Amount, string Currency,
    string Status, string StatusLabel, bool IsFree, string? CheckoutUrl, DateOnly SortDate);
public sealed record AppointmentRequest(Guid CustomerId, Guid VehicleId, DateTimeOffset StartsAt, string Reason);
public sealed record AppointmentStatusRequest(string Status);
public sealed record AppointmentSettingsDto(string OpenTime, string CloseTime, int SlotMinutes, int CapacityPerSlot, string WorkingDays);
public sealed record AppointmentSettingsRequest(string OpenTime, string CloseTime, int SlotMinutes, int CapacityPerSlot, List<int> WorkingDays);
public sealed record CashEntryRequest(string Type, string Category, string Description, decimal Amount, DateOnly? EntryDate, Guid? WorkOrderId, string? PaymentMethod = null);
public sealed record CashDayCloseRequest(DateOnly? Date, decimal CountedCash, string? Note);
public sealed record CashMethodTotalDto(string Method, string Label, decimal Income, decimal Expense, decimal Net);
public sealed record CashDayClosingDto(Guid Id, DateOnly ClosingDate, decimal ExpectedCash, decimal ExpectedCard, decimal ExpectedTransfer, decimal ExpectedOther, decimal ExpectedUnspecified, decimal CountedCash, decimal Difference, string? Note, DateTimeOffset ClosedAt);
public sealed record CashDayReport(DateOnly Date, List<CashMethodTotalDto> ByMethod, decimal ExpectedCash, decimal ExpectedCard, decimal ExpectedTransfer, decimal ExpectedOther, decimal ExpectedUnspecified, decimal NetTotal, int EntryCount, CashDayClosingDto? Closing);
