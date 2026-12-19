using System.Data;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Reusable work packages ("oil change", "timing belt", ...) that a shop can apply to a work
/// order in one step. Parts follow the same stock rules as manually added line items.
/// </summary>
public static class TemplateEndpoints
{
    public static void MapTemplateEndpoints(this RouteGroupBuilder api)
    {
        var templates = api.MapGroup("/work-order-templates").RequireAuthorization("Shop");

        templates.MapGet("", async (AppDbContext db) =>
        {
            var rows = await db.WorkOrderTemplates.AsNoTracking().Include(x => x.Lines).OrderBy(x => x.Name).ToListAsync();
            var partNames = await LoadPartNames(db, rows);
            return Results.Ok(rows.Select(x => ToDto(x, partNames)).ToList());
        });

        templates.MapPost("", async (WorkOrderTemplateRequest request, AppDbContext db, TenantScope scope) =>
        {
            var error = await ValidateAsync(request, db, scope);
            if (error is not null) return Results.BadRequest(new { message = error });
            var name = request.Name.Trim();
            if (await db.WorkOrderTemplates.AnyAsync(x => x.Name == name))
                return Results.Conflict(new { message = "Bu adla bir şablon zaten var. Farklı bir ad seçin." });

            var template = new WorkOrderTemplate { Name = name, Description = NullIfEmpty(request.Description) };
            foreach (var line in request.Lines!)
                template.Lines.Add(ToEntity(line));
            db.WorkOrderTemplates.Add(template);
            await db.SaveChangesAsync();
            var partNames = await LoadPartNames(db, [template]);
            return Results.Created($"/api/v1/work-order-templates/{template.Id}", ToDto(template, partNames));
        }).RequireAuthorization("Manager");

        templates.MapPut("/{id:guid}", async (Guid id, WorkOrderTemplateRequest request, AppDbContext db, TenantScope scope) =>
        {
            var template = await db.WorkOrderTemplates.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (template is null) return Results.NotFound();
            var error = await ValidateAsync(request, db, scope);
            if (error is not null) return Results.BadRequest(new { message = error });
            var name = request.Name.Trim();
            if (await db.WorkOrderTemplates.AnyAsync(x => x.Id != id && x.Name == name))
                return Results.Conflict(new { message = "Bu adla başka bir şablon var. Farklı bir ad seçin." });

            template.Name = name;
            template.Description = NullIfEmpty(request.Description);
            db.WorkOrderTemplateLines.RemoveRange(template.Lines);
            template.Lines.Clear();
            foreach (var line in request.Lines!)
                db.WorkOrderTemplateLines.Add(new WorkOrderTemplateLine
                {
                    TemplateId = template.Id,
                    Type = line.Type,
                    Description = line.Description.Trim(),
                    Quantity = line.Quantity,
                    UnitPrice = line.UnitPrice,
                    PartId = line.Type == WorkLineType.Part ? line.PartId : null
                });
            await db.SaveChangesAsync();
            var refreshed = await db.WorkOrderTemplates.AsNoTracking().Include(x => x.Lines).SingleAsync(x => x.Id == id);
            return Results.Ok(ToDto(refreshed, await LoadPartNames(db, [refreshed])));
        }).RequireAuthorization("Manager");

        templates.MapDelete("/{id:guid}", async (Guid id, AppDbContext db) =>
        {
            var template = await db.WorkOrderTemplates.SingleOrDefaultAsync(x => x.Id == id);
            if (template is null) return Results.NotFound();
            db.WorkOrderTemplates.Remove(template);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Manager");

        api.MapPost("/work-orders/{id:guid}/apply-template", async (Guid id, ApplyTemplateRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status is WorkOrderStatus.Completed or WorkOrderStatus.Delivered or WorkOrderStatus.Cancelled)
                return Results.Conflict(new { message = "Tamamlanan, teslim edilen veya iptal edilen iş emrine şablon uygulanamaz." });
            var template = await db.WorkOrderTemplates.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == request.TemplateId);
            if (template is null) return Results.NotFound(new { message = "Bakım şablonu bulunamadı." });
            if (template.Lines.Count == 0) return Results.BadRequest(new { message = "Şablonda uygulanacak kalem yok." });
            if (order.Lines.Count + template.Lines.Count > 100)
                return Results.Conflict(new { message = "Bir iş emrinde en fazla 100 kalem olabilir." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var inventoryEnabled = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory);
            var partIds = template.Lines.Where(x => x.PartId.HasValue).Select(x => x.PartId!.Value).Distinct().ToList();
            var parts = partIds.Count == 0
                ? new Dictionary<Guid, InventoryPart>()
                : await db.InventoryParts.Where(x => partIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
            foreach (var line in template.Lines)
            {
                if (line.Type == WorkLineType.Part && line.PartId is Guid partId && !parts.ContainsKey(partId))
                    return Results.BadRequest(new { message = $"“{line.Description}” kaleminin stok kartı artık bulunmuyor. Şablonu güncelleyin." });
                if (line.Type == WorkLineType.Part && line.PartId is null && inventoryEnabled)
                    return Results.BadRequest(new { message = "Stok takibi açıkken parça satırları için stok kartı gerekir. Şablonu güncelleyin." });
                if (line.Type == WorkLineType.Part && line.PartId is not null && !inventoryEnabled)
                    return Results.BadRequest(new { message = "Stok takibi bu planda kapalı. Şablondaki parça satırlarını stok kartı olmadan güncelleyin." });
            }

            var deductNow = order.Status is WorkOrderStatus.InProgress or WorkOrderStatus.QualityCheck;
            if (deductNow)
            {
                foreach (var group in template.Lines.Where(x => x.PartId.HasValue).GroupBy(x => x.PartId!.Value))
                {
                    var part = parts[group.Key];
                    var required = group.Sum(x => x.Quantity);
                    var available = await BranchStockLedger.AvailableAsync(db, order.BranchId, part.Id);
                    if (available < required)
                        return Results.Conflict(new
                        {
                            code = "insufficient_stock",
                            message = $"{part.Name} için bu şubede yeterli stok yok. Mevcut: {available:0.###}, gerekli: {required:0.###}.",
                            stockShortages = new[] { new StockShortageDto(part.Id, part.Name, required, available, Math.Max(0, required - available), order.Id) }
                        });
                }
            }

            var linkedLaborIds = template.Lines.Where(x => x.LaborServiceId.HasValue).Select(x => x.LaborServiceId!.Value).Distinct().ToList();
            var laborDefaults = linkedLaborIds.Count == 0
                ? new Dictionary<Guid, decimal>()
                : await db.LaborServices.AsNoTracking().Where(x => linkedLaborIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.DefaultPrice);
            var laborBranchPrices = linkedLaborIds.Count == 0
                ? new Dictionary<Guid, decimal>()
                : await db.BranchLaborPrices.AsNoTracking().Where(x => x.BranchId == order.BranchId && linkedLaborIds.Contains(x.LaborServiceId)).ToDictionaryAsync(x => x.LaborServiceId, x => x.Price);
            foreach (var templateLine in template.Lines)
            {
                var part = templateLine.PartId is Guid partId ? parts[partId] : null;
                // Linked labor lines use the branch price at apply time, so templates never
                // lock in an old price.
                var unitPrice = templateLine.UnitPrice;
                if (templateLine.Type == WorkLineType.Labor && templateLine.LaborServiceId is Guid laborId && laborDefaults.TryGetValue(laborId, out var defaultPrice))
                    unitPrice = laborBranchPrices.GetValueOrDefault(laborId, defaultPrice);
                var line = new WorkOrderLine
                {
                    WorkOrderId = order.Id,
                    Type = templateLine.Type,
                    Description = templateLine.Description,
                    Quantity = templateLine.Quantity,
                    UnitPrice = unitPrice,
                    PartId = part?.Id,
                    StockDeducted = deductNow && part is not null
                };
                db.WorkOrderLines.Add(line);
                if (deductNow && part is not null)
                {
                    await BranchStockLedger.ApplyAsync(db, order.BranchId, part, -templateLine.Quantity);
                    db.StockMovements.Add(new StockMovement
                    {
                        PartId = part.Id,
                        WorkOrderId = order.Id,
                        WorkOrderLineId = line.Id,
                        QuantityDelta = -templateLine.Quantity,
                        Reason = $"İş emri {order.Number} şablonu: {template.Name}",
                        IdempotencyKey = $"order-line:{line.Id}"
                    });
                }
                db.AuditEvents.Add(new AuditEvent
                {
                    TenantId = scope.TenantId,
                    UserId = scope.UserId,
                    EntityType = "WorkOrder",
                    EntityId = order.Id,
                    FieldName = "LineAdded",
                    AfterValue = WorkshopEndpoints.DescribeLine(line, part),
                    Reason = $"İş emri {order.Number} için “{template.Name}” şablonu uygulandı."
                });
            }

            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { applied = template.Lines.Count, message = $"{template.Lines.Count} kalem şablondan eklendi." });
        }).RequireAuthorization("Shop");
    }

    private static async Task<string?> ValidateAsync(WorkOrderTemplateRequest request, AppDbContext db, TenantScope scope)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > 120)
            return "Şablon adı 1–120 karakter olmalıdır.";
        if ((request.Description?.Trim().Length ?? 0) > 500)
            return "Şablon açıklaması en fazla 500 karakter olabilir.";
        if (request.Lines is null || request.Lines.Count == 0)
            return "Şablona en az bir kalem ekleyin.";
        if (request.Lines.Count > 50)
            return "Bir şablonda en fazla 50 kalem olabilir.";

        var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
        var inventoryEnabled = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory);
        var partIds = new List<Guid>();
        var laborServiceIds = new List<Guid>();
        foreach (var line in request.Lines)
        {
            if (!Enum.IsDefined(line.Type))
                return "Geçerli bir kalem türü seçin.";
            if (string.IsNullOrWhiteSpace(line.Description) || line.Description.Trim().Length > 500)
                return "Her kalem için 1–500 karakter açıklama girin.";
            if (line.Quantity <= 0)
                return "Kalem miktarı sıfırdan büyük olmalıdır.";
            if (line.UnitPrice < 0)
                return "Birim fiyat negatif olamaz.";
            if (line.Type == WorkLineType.Part && line.PartId is null && inventoryEnabled)
                return $"“{line.Description.Trim()}” için stok kartı seçin.";
            if (line.Type == WorkLineType.Part && line.PartId is not null && !inventoryEnabled)
                return "Stok takibi bu planda kapalı; parça satırlarını stok kartı olmadan açıklama olarak ekleyin.";
            if (line.Type == WorkLineType.Part && line.PartId is Guid partId)
                partIds.Add(partId);
            if (line.Type == WorkLineType.Labor && line.LaborServiceId is Guid laborServiceId)
                laborServiceIds.Add(laborServiceId);
            if (line.Type != WorkLineType.Labor && line.LaborServiceId is not null)
                return "İşçilik hizmeti yalnızca işçilik satırında seçilebilir.";
        }
        if (partIds.Count > 0)
        {
            var distinct = partIds.Distinct().ToList();
            var existing = await db.InventoryParts.CountAsync(x => distinct.Contains(x.Id));
            if (existing != distinct.Count)
                return "Seçilen parçalardan biri bu işletmede bulunamadı.";
        }
        if (laborServiceIds.Count > 0)
        {
            var distinct = laborServiceIds.Distinct().ToList();
            if (await db.LaborServices.CountAsync(x => distinct.Contains(x.Id)) != distinct.Count)
                return "Seçilen işçilik hizmetlerinden biri bu işletmede bulunamadı.";
        }
        return null;
    }

    private static async Task<Dictionary<Guid, string>> LoadPartNames(AppDbContext db, IEnumerable<WorkOrderTemplate> templates)
    {
        var partIds = templates.SelectMany(x => x.Lines).Where(x => x.PartId.HasValue).Select(x => x.PartId!.Value).Distinct().ToList();
        return partIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await db.InventoryParts.AsNoTracking().Where(x => partIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
    }

    private static WorkOrderTemplateLine ToEntity(WorkOrderTemplateLineRequest line) => new()
    {
        Type = line.Type,
        Description = line.Description.Trim(),
        Quantity = line.Quantity,
        UnitPrice = line.UnitPrice,
        PartId = line.Type == WorkLineType.Part ? line.PartId : null,
        LaborServiceId = line.Type == WorkLineType.Labor ? line.LaborServiceId : null
    };

    private static WorkOrderTemplateDto ToDto(WorkOrderTemplate template, IReadOnlyDictionary<Guid, string> partNames) =>
        new(template.Id, template.Name, template.Description, template.CreatedAt,
            template.Lines.OrderBy(x => x.CreatedAt).Select(x => new WorkOrderTemplateLineDto(x.Id, x.Type.ToString(), x.Description, x.Quantity, x.UnitPrice, x.PartId,
                x.PartId is Guid partId && partNames.TryGetValue(partId, out var name) ? name : null, x.LaborServiceId)).ToList());

    private static string? NullIfEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record WorkOrderTemplateLineRequest(WorkLineType Type, string Description, decimal Quantity, decimal UnitPrice, Guid? PartId, Guid? LaborServiceId = null);
public sealed record WorkOrderTemplateRequest(string Name, string? Description, List<WorkOrderTemplateLineRequest>? Lines);
public sealed record WorkOrderTemplateLineDto(Guid Id, string Type, string Description, decimal Quantity, decimal UnitPrice, Guid? PartId, string? PartName, Guid? LaborServiceId = null);
public sealed record WorkOrderTemplateDto(Guid Id, string Name, string? Description, DateTimeOffset CreatedAt, List<WorkOrderTemplateLineDto> Lines);
public sealed record ApplyTemplateRequest(Guid TemplateId);
