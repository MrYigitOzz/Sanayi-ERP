using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class WorkshopEndpoints
{
    private static readonly (string Code, string Label)[] QualityCheckItems =
    [
        ("leaks", "Sıvı ve yağ kaçağı kontrolü"),
        ("brakes", "Fren sistemi kontrolü"),
        ("lights", "Aydınlatma ve sinyaller"),
        ("tires", "Lastik ve basınç kontrolü"),
        ("operation", "Çalışma / test kontrolü")
    ];

    public static void MapWorkshopEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("").RequireAuthorization("Shop");

        shop.MapGet("/customers", async (string? q, AppDbContext db) =>
        {
            var query = db.Customers.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var search = q.Trim().ToLower();
                query = query.Where(x => x.Name.ToLower().Contains(search) || (x.Phone != null && x.Phone.Contains(search)) || (x.Email != null && x.Email.ToLower().Contains(search)));
            }
            return Results.Ok(await query.OrderBy(x => x.Name).Take(100).Select(x => new CustomerDto(x.Id, x.Name, x.Phone, x.Email, x.Notes)).ToListAsync());
        });

        shop.MapPost("/customers", async (CustomerRequest request, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(request.Name)) return Results.BadRequest(new { message = "Müşteri adı gerekli." });
            var customer = new Customer { Name = request.Name.Trim(), Phone = request.Phone?.Trim(), Email = request.Email?.Trim().ToLowerInvariant(), Notes = request.Notes?.Trim() };
            db.Customers.Add(customer);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/customers/{customer.Id}", new CustomerDto(customer.Id, customer.Name, customer.Phone, customer.Email, customer.Notes));
        });

        shop.MapPut("/customers/{id:guid}", async (Guid id, CustomerUpdateRequest request, AppDbContext db, TenantScope scope) =>
        {
            var customer = await db.Customers.SingleOrDefaultAsync(x => x.Id == id);
            if (customer is null) return Results.NotFound();
            var before = $"{customer.Name}|{customer.Phone}|{customer.Email}";
            customer.Name = request.Name.Trim(); customer.Phone = request.Phone?.Trim(); customer.Email = request.Email?.Trim().ToLowerInvariant();
            db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Customer", EntityId = id, FieldName = "Contact", BeforeValue = before, AfterValue = $"{customer.Name}|{customer.Phone}|{customer.Email}", Reason = request.Reason.Trim() });
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        shop.MapGet("/vehicles", async (string? q, AppDbContext db) =>
        {
            var local = db.CustomerVehicles.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var search = NormalizePlate(q);
                var matches = await db.Vehicles.AsNoTracking().Where(v => v.Plate.Replace(" ", "").ToUpper().Contains(search) || (v.Vin != null && v.Vin.ToUpper().Contains(q.Trim().ToUpper()))).Select(v => v.Id).ToListAsync();
                local = local.Where(x => matches.Contains(x.VehicleId));
            }
            return Results.Ok(await (from link in local
                                     join vehicle in db.Vehicles.AsNoTracking() on link.VehicleId equals vehicle.Id
                                     orderby vehicle.Plate
                                     select new VehicleTenantDto(vehicle.Id, link.CustomerId, vehicle.Plate, vehicle.Vin, vehicle.Make, vehicle.Model, vehicle.ModelYear)).Distinct().Take(100).ToListAsync());
        });

        shop.MapPost("/vehicles", async (VehicleRequest request, AppDbContext db) =>
        {
            var customer = await db.Customers.AnyAsync(x => x.Id == request.CustomerId);
            if (!customer) return Results.BadRequest(new { message = "Müşteri bulunamadı." });
            var plate = NormalizePlate(request.Plate);
            if (plate.Length < 4) return Results.BadRequest(new { message = "Plaka geçersiz." });
            var activePlate = await db.VehiclePlateHistories.AsNoTracking().SingleOrDefaultAsync(x => x.Plate == plate && x.ValidTo == null);
            var vehicle = activePlate is null ? null : await db.Vehicles.SingleOrDefaultAsync(x => x.Id == activePlate.VehicleId);
            if (vehicle is null)
            {
                vehicle = new Vehicle { Plate = plate, Vin = NullIfEmpty(request.Vin)?.ToUpperInvariant(), Make = NullIfEmpty(request.Make), Model = NullIfEmpty(request.Model), ModelYear = request.ModelYear };
                db.Vehicles.Add(vehicle);
                db.VehiclePlateHistories.Add(new VehiclePlateHistory { VehicleId = vehicle.Id, Plate = plate });
            }
            if (!await db.CustomerVehicles.AnyAsync(x => x.CustomerId == request.CustomerId && x.VehicleId == vehicle.Id))
                db.CustomerVehicles.Add(new CustomerVehicle { CustomerId = request.CustomerId, VehicleId = vehicle.Id });
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/vehicles/{vehicle.Id}", new VehicleDto(vehicle.Id, vehicle.Plate, vehicle.Vin, vehicle.Make, vehicle.Model, vehicle.ModelYear));
        });

        shop.MapPut("/vehicles/{id:guid}/plate", async (Guid id, PlateChangeRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (!await db.CustomerVehicles.AnyAsync(x => x.VehicleId == id)) return Results.NotFound();
            var vehicle = await db.Vehicles.SingleOrDefaultAsync(x => x.Id == id);
            if (vehicle is null) return Results.NotFound();
            var plate = NormalizePlate(request.Plate);
            if (plate.Length < 4) return Results.BadRequest(new { message = "Plaka geçersiz." });
            if (await db.VehiclePlateHistories.AnyAsync(x => x.Plate == plate && x.ValidTo == null && x.VehicleId != id)) return Results.Conflict(new { message = "Bu plaka başka bir araçta kayıtlı." });
            var oldPlate = vehicle.Plate;
            var active = await db.VehiclePlateHistories.SingleOrDefaultAsync(x => x.VehicleId == id && x.ValidTo == null);
            if (active is not null) active.ValidTo = DateTimeOffset.UtcNow;
            vehicle.Plate = plate;
            db.VehiclePlateHistories.Add(new VehiclePlateHistory { VehicleId = id, Plate = plate, ChangedByUserId = scope.UserId });
            db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Vehicle", EntityId = id, FieldName = "Plate", BeforeValue = oldPlate, AfterValue = plate, Reason = request.Reason.Trim() });
            await db.SaveChangesAsync();
            return Results.Ok(new VehicleDto(vehicle.Id, vehicle.Plate, vehicle.Vin, vehicle.Make, vehicle.Model, vehicle.ModelYear));
        });

        shop.MapPost("/work-orders", async (WorkOrderCreateRequest request, AppDbContext db, TenantScope scope, HttpRequest httpRequest, CancellationToken ct) =>
        {
            var lines = request.Lines ?? [];
            var key = httpRequest.Headers["Idempotency-Key"].FirstOrDefault()?.Trim();
            if (key is { Length: > 120 } || key is { Length: 0 })
                return Results.BadRequest(new { message = "Idempotency-Key boş olmamalı ve 120 karakteri aşmamalı." });

            var hasCustomerId = request.CustomerId.HasValue;
            var hasNewCustomer = request.NewCustomer is not null;
            var hasVehicleId = request.VehicleId.HasValue;
            var hasNewVehicle = request.NewVehicle is not null;
            var errors = new Dictionary<string, string[]>();
            if (hasCustomerId == hasNewCustomer) errors["customer"] = ["Kayıtlı müşteri kimliği veya yeni müşteri bilgisi gönderin."];
            if (hasVehicleId == hasNewVehicle) errors["vehicle"] = ["Kayıtlı araç kimliği veya yeni araç bilgisi gönderin."];
            if (hasNewCustomer && string.IsNullOrWhiteSpace(request.NewCustomer!.Name)) errors["newCustomer.name"] = ["Müşteri adı gerekli."];
            if (hasNewVehicle && NormalizePlate(request.NewVehicle!.Plate).Length < 4) errors["newVehicle.plate"] = ["Plaka geçersiz."];
            if (request.Mileage < 0) errors["mileage"] = ["Kilometre sıfırdan küçük olamaz."];
            if (lines.Count is < 1 or > 100) errors["lines"] = ["İş emrinde 1–100 arası işçilik/parça satırı bulunmalı."];
            else if (lines.Any(x => !Enum.IsDefined(x.Type) || string.IsNullOrWhiteSpace(x.Description) || x.Quantity <= 0 || x.UnitPrice < 0 || (x.Type == WorkLineType.Part && x.PartId is null)))
                errors["lines"] = ["Her satırda geçerli tür, açıklama, pozitif miktar ve sıfırdan küçük olmayan fiyat bulunmalı. Parça satırında stok kartı seçilmeli."];
            if (errors.Count > 0) return Results.BadRequest(new { message = "Araç kabulü için bazı alanları düzeltin.", errors });

            var payloadHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(request))));
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            if (key is not null)
            {
                var prior = await db.WorkOrders.AsNoTracking().Include(x => x.Lines).SingleOrDefaultAsync(x => x.IntakeIdempotencyKey == key, ct);
                if (prior is not null)
                {
                    await tx.RollbackAsync(ct);
                    return prior.IntakePayloadHash == payloadHash
                        ? Results.Ok(new { prior.Id, prior.Number, status = prior.Status.ToString(), total = prior.Lines.Sum(x => x.Quantity * x.UnitPrice), prior.CustomerId, prior.VehicleId, duplicate = true })
                        : Results.Conflict(new { message = "Bu kabul anahtarı farklı bir formla daha önce kullanılmış. Formu yenileyip tekrar deneyin." });
                }
            }

            Customer customer;
            if (hasCustomerId)
            {
                var existingCustomer = await db.Customers.SingleOrDefaultAsync(x => x.Id == request.CustomerId, ct);
                if (existingCustomer is null) return Results.BadRequest(new { message = "Müşteri bu işletmede bulunamadı.", errors = new { customerId = new[] { "Kayıtlı müşteriyi yeniden seçin." } } });
                customer = existingCustomer;
            }
            else
            {
                var draft = request.NewCustomer!;
                customer = new Customer { Name = draft.Name.Trim(), Phone = NullIfEmpty(draft.Phone), Email = NullIfEmpty(draft.Email)?.ToLowerInvariant(), Notes = NullIfEmpty(draft.Notes) };
                db.Customers.Add(customer);
            }

            Vehicle vehicle;
            if (hasVehicleId)
            {
                var linked = await db.CustomerVehicles.AnyAsync(x => x.CustomerId == customer.Id && x.VehicleId == request.VehicleId, ct);
                var existingVehicle = linked ? await db.Vehicles.SingleOrDefaultAsync(x => x.Id == request.VehicleId, ct) : null;
                if (existingVehicle is null)
                {
                    await tx.RollbackAsync(ct);
                    return Results.BadRequest(new { message = "Seçilen araç bu müşteriye bağlı değil veya artık kayıtlı değil.", errors = new { vehicleId = new[] { "Müşteriyle ilişkili aracı yeniden seçin." } } });
                }
                vehicle = existingVehicle;
            }
            else
            {
                var draft = request.NewVehicle!;
                var plate = NormalizePlate(draft.Plate);
                var activePlate = await db.VehiclePlateHistories.AsNoTracking().SingleOrDefaultAsync(x => x.Plate == plate && x.ValidTo == null, ct);
                var existingVehicle = activePlate is null ? null : await db.Vehicles.SingleOrDefaultAsync(x => x.Id == activePlate.VehicleId, ct);
                if (existingVehicle is null)
                {
                    vehicle = new Vehicle { Plate = plate, Vin = NullIfEmpty(draft.Vin)?.ToUpperInvariant(), Make = NullIfEmpty(draft.Make), Model = NullIfEmpty(draft.Model), ModelYear = draft.ModelYear };
                    db.Vehicles.Add(vehicle);
                    db.VehiclePlateHistories.Add(new VehiclePlateHistory { VehicleId = vehicle.Id, Plate = plate, ChangedByUserId = scope.UserId });
                }
                else vehicle = existingVehicle;
                if (!await db.CustomerVehicles.AnyAsync(x => x.CustomerId == customer.Id && x.VehicleId == vehicle.Id, ct))
                    db.CustomerVehicles.Add(new CustomerVehicle { CustomerId = customer.Id, VehicleId = vehicle.Id });
            }

            if (request.NewVehicle?.ModelYear is int year && (year < 1950 || year > DateTime.UtcNow.Year + 1))
            {
                await tx.RollbackAsync(ct);
                return Results.BadRequest(new { message = "Model yılı geçersiz.", errors = new { newVehicle = new[] { "Model yılı 1950 ile gelecek yıl arasında olmalı." } } });
            }

            var partIds = lines.Where(x => x.PartId.HasValue).Select(x => x.PartId!.Value).Distinct().ToList();
            if (partIds.Count > 0 && await db.InventoryParts.CountAsync(x => partIds.Contains(x.Id), ct) != partIds.Count)
            {
                await tx.RollbackAsync(ct);
                return Results.BadRequest(new { message = "İş emrindeki stok parçalarından biri bu işletmede bulunamadı.", errors = new { lines = new[] { "Stok parçasını yeniden seçin." } } });
            }
            if (request.AssignedUserId is Guid assignedUserId && !await db.Memberships.AnyAsync(x => x.UserId == assignedUserId && x.IsActive && x.Role == "Technician", ct))
            {
                await tx.RollbackAsync(ct);
                return Results.BadRequest(new { message = "Atanan usta bu işletmede etkin bir teknisyen değil.", errors = new { assignedUserId = new[] { "Etkin bir teknisyen seçin." } } });
            }

            var count = await db.WorkOrders.CountAsync(ct);
            var order = new WorkOrder
            {
                Number = $"IS-{DateTime.UtcNow:yyMMdd}-{count + 1:0000}", IntakeIdempotencyKey = key, IntakePayloadHash = key is null ? null : payloadHash,
                CustomerId = customer.Id, VehicleId = vehicle.Id, AssignedUserId = request.AssignedUserId,
                Mileage = request.Mileage, CustomerComplaint = NullIfEmpty(request.CustomerComplaint), DamageNotes = NullIfEmpty(request.DamageNotes), InternalNotes = NullIfEmpty(request.InternalNotes),
                Lines = lines.Select(x => new WorkOrderLine { Type = x.Type, Description = x.Description.Trim(), Quantity = x.Quantity, UnitPrice = x.UnitPrice, PartId = x.PartId }).ToList()
            };
            db.WorkOrders.Add(order);
            db.WorkOrderStatusChanges.Add(new WorkOrderStatusChange { WorkOrderId = order.Id, ToStatus = WorkOrderStatus.Received, Note = "Araç kabul edildi." });
            db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "WorkOrder", EntityId = order.Id, FieldName = "Status", BeforeValue = null, AfterValue = WorkOrderStatus.Received.ToString(), Reason = "İş emri oluşturuldu." });
            try
            {
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
            }
            catch (DbUpdateException) when (key is not null)
            {
                await tx.RollbackAsync(ct);
                var prior = await db.WorkOrders.AsNoTracking().Include(x => x.Lines).SingleOrDefaultAsync(x => x.IntakeIdempotencyKey == key, ct);
                if (prior is null) throw;
                return prior.IntakePayloadHash == payloadHash
                    ? Results.Ok(new { prior.Id, prior.Number, status = prior.Status.ToString(), total = prior.Lines.Sum(x => x.Quantity * x.UnitPrice), prior.CustomerId, prior.VehicleId, duplicate = true })
                    : Results.Conflict(new { message = "Bu kabul anahtarı farklı bir formla daha önce kullanılmış. Formu yenileyip tekrar deneyin." });
            }
            return Results.Created($"/api/v1/work-orders/{order.Id}", new { order.Id, order.Number, status = order.Status.ToString(), total = order.Lines.Sum(x => x.Quantity * x.UnitPrice), order.CustomerId, order.VehicleId, duplicate = false });
        });

        shop.MapGet("/work-orders", async (string? status, string? q, AppDbContext db) =>
        {
            var orders = db.WorkOrders.AsNoTracking();
            if (Enum.TryParse<WorkOrderStatus>(status, true, out var parsed)) orders = orders.Where(x => x.Status == parsed);
            if (!string.IsNullOrWhiteSpace(q)) orders = orders.Where(x => x.Number.Contains(q) || (x.CustomerComplaint != null && x.CustomerComplaint.Contains(q)));
            var rows = await (from w in orders orderby w.OpenedAt descending
                              join c in db.Customers.AsNoTracking() on w.CustomerId equals c.Id
                              join v in db.Vehicles.AsNoTracking() on w.VehicleId equals v.Id
                              select new WorkOrderListDto(w.Id, w.Number, c.Name, v.Plate, v.Make, v.Model, w.Status.ToString(), w.Mileage, w.OpenedAt, w.Lines.Sum(l => l.Quantity * l.UnitPrice), w.AssignedUserId))
                .Take(100).ToListAsync();
            return Results.Ok(rows);
        });

        shop.MapGet("/work-orders/{id:guid}", async (Guid id, AppDbContext db) =>
        {
            var order = await db.WorkOrders.AsNoTracking().Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            var customer = await db.Customers.AsNoTracking().SingleAsync(x => x.Id == order.CustomerId);
            var vehicle = await db.Vehicles.AsNoTracking().SingleAsync(x => x.Id == order.VehicleId);
            var assignedUserName = order.AssignedUserId is Guid assigned ? await db.Users.AsNoTracking().Where(x => x.Id == assigned).Select(x => x.DisplayName).SingleOrDefaultAsync() : null;
            var history = await db.WorkOrderStatusChanges.AsNoTracking().Where(x => x.WorkOrderId == id).OrderBy(x => x.CreatedAt).Select(x => new StatusHistoryDto(x.FromStatus == null ? null : x.FromStatus.ToString(), x.ToStatus.ToString(), x.Note, x.CreatedAt)).ToListAsync();
            return Results.Ok(new WorkOrderDetailDto(order.Id, order.Number, order.Status.ToString(), new CustomerDto(customer.Id, customer.Name, customer.Phone, customer.Email, customer.Notes), new VehicleDto(vehicle.Id, vehicle.Plate, vehicle.Vin, vehicle.Make, vehicle.Model, vehicle.ModelYear), order.Mileage, order.CustomerComplaint, order.DamageNotes, order.InternalNotes, order.OpenedAt, order.CompletedAt, order.DeliveredAt, order.AssignedUserId, assignedUserName, order.Lines.Select(l => new WorkOrderLineDto(l.Id, l.Type.ToString(), l.Description, l.Quantity, l.UnitPrice, l.PartId, l.StockDeducted)).ToList(), history));
        });

        shop.MapGet("/work-orders/{id:guid}/quality-check", async (Guid id, AppDbContext db) =>
        {
            if (!await db.WorkOrders.AnyAsync(x => x.Id == id)) return Results.NotFound();
            return Results.Ok(await db.WorkOrderQualityCheckItems.AsNoTracking().Where(x => x.WorkOrderId == id).OrderBy(x => x.Code)
                .Select(x => new QualityCheckItemDto(x.Code, x.Label, x.Result, x.Note, x.CheckedByUserId, x.CheckedAt)).ToListAsync());
        });

        shop.MapPut("/work-orders/{id:guid}/quality-check", async (Guid id, QualityCheckUpdateRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status != WorkOrderStatus.QualityCheck) return Results.Conflict(new { message = "Kontrol listesi yalnızca kalite kontrol aşamasında düzenlenebilir." });
            if (request.Items.Count != QualityCheckItems.Length || request.Items.Select(x => x.Code).Distinct(StringComparer.Ordinal).Count() != QualityCheckItems.Length ||
                request.Items.Any(x => !QualityCheckItems.Any(spec => spec.Code == x.Code) || x.Result is not ("Pass" or "Attention" or "NotApplicable") || (x.Result == "Attention" && string.IsNullOrWhiteSpace(x.Note))))
                return Results.BadRequest(new { message = "Beş kontrol maddesinin her biri için Geçti, Dikkat veya Uygulanamaz seçin. Dikkat seçimine not ekleyin." });

            var rows = await db.WorkOrderQualityCheckItems.Where(x => x.WorkOrderId == id).ToListAsync();
            if (rows.Count != QualityCheckItems.Length) return Results.Conflict(new { message = "Kalite kontrol listesi henüz oluşturulmamış." });
            var now = DateTimeOffset.UtcNow;
            foreach (var row in rows)
            {
                var item = request.Items.Single(x => x.Code == row.Code);
                row.Result = item.Result;
                row.Note = string.IsNullOrWhiteSpace(item.Note) ? null : item.Note.Trim();
                row.CheckedByUserId = scope.UserId;
                row.CheckedAt = now;
            }
            await db.SaveChangesAsync();
            return Results.Ok(rows.OrderBy(x => x.Code).Select(x => new QualityCheckItemDto(x.Code, x.Label, x.Result, x.Note, x.CheckedByUserId, x.CheckedAt)));
        });

        shop.MapPost("/work-orders/{id:guid}/status", async (Guid id, StatusChangeRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (!Enum.TryParse<WorkOrderStatus>(request.Status, true, out var target)) return Results.BadRequest(new { message = "İş emri durumu geçersiz." });
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var order = await db.WorkOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (!Allowed(order.Status, target)) return Results.Conflict(new { message = $"{order.Status} durumundan {target} durumuna geçiş yapılamaz." });
            var previous = order.Status;
            if (target == WorkOrderStatus.Completed)
            {
                var checks = await db.WorkOrderQualityCheckItems.Where(x => x.WorkOrderId == id).ToListAsync();
                if (checks.Count != QualityCheckItems.Length || checks.Any(x => x.Result == "Pending" || (x.Result == "Attention" && string.IsNullOrWhiteSpace(x.Note))))
                    return Results.Conflict(new { message = "Araç tamamlanmadan önce kalite kontrol listesindeki tüm maddeler kaydedilmelidir." });
            }
            if (target == WorkOrderStatus.InProgress)
            {
                foreach (var line in order.Lines.Where(x => x.Type == WorkLineType.Part && x.PartId != null && !x.StockDeducted))
                {
                    var part = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == line.PartId);
                    if (part is null) return Results.BadRequest(new { message = $"Parça kartı bulunamadı: {line.Description}" });
                    if (part.QuantityOnHand < line.Quantity) return Results.Conflict(new { message = $"Yetersiz stok: {part.Name}. Mevcut: {part.QuantityOnHand}." });
                    part.QuantityOnHand -= line.Quantity;
                    line.StockDeducted = true;
                    db.StockMovements.Add(new StockMovement { PartId = part.Id, WorkOrderId = order.Id, WorkOrderLineId = line.Id, QuantityDelta = -line.Quantity, Reason = $"İş emri {order.Number} tüketimi", IdempotencyKey = $"order-line:{line.Id}" });
                }
            }
            order.Status = target;
            if (target == WorkOrderStatus.QualityCheck)
            {
                if (!await db.WorkOrderQualityCheckItems.AnyAsync(x => x.WorkOrderId == order.Id))
                    foreach (var item in QualityCheckItems)
                        db.WorkOrderQualityCheckItems.Add(new WorkOrderQualityCheckItem { WorkOrderId = order.Id, Code = item.Code, Label = item.Label });
            }
            if (target == WorkOrderStatus.Completed) order.CompletedAt = DateTimeOffset.UtcNow;
            if (target == WorkOrderStatus.Delivered) order.DeliveredAt = DateTimeOffset.UtcNow;
            db.WorkOrderStatusChanges.Add(new WorkOrderStatusChange { WorkOrderId = order.Id, FromStatus = previous, ToStatus = target, Note = request.Note?.Trim() });
            db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "WorkOrder", EntityId = order.Id, FieldName = "Status", BeforeValue = previous.ToString(), AfterValue = target.ToString(), Reason = request.Note?.Trim() ?? "Durum güncellendi." });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { order.Id, status = order.Status.ToString(), order.CompletedAt, order.DeliveredAt });
        });

        shop.MapPost("/work-orders/{id:guid}/publish-history", async (Guid id, PublishHistoryRequest request, AppDbContext db) =>
        {
            var order = await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status is not (WorkOrderStatus.Completed or WorkOrderStatus.Delivered)) return Results.Conflict(new { message = "Araç geçmişi yalnızca iş tamamlandıktan sonra paylaşılabilir." });
            if (await db.SharedServiceRecords.AnyAsync(x => x.WorkOrderId == id)) return Results.Conflict(new { message = "Bu servis ziyareti zaten araç geçmişine eklendi." });
            var record = new SharedServiceRecord { VehicleId = order.VehicleId, WorkOrderId = order.Id, Summary = request.Summary.Trim(), Mileage = order.Mileage, ServicedAt = order.CompletedAt ?? DateTimeOffset.UtcNow, DocumentsShared = request.DocumentsShared };
            db.SharedServiceRecords.Add(record);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/shared-history/{record.Id}", new { record.Id, record.VehicleId, record.Summary, record.Mileage, record.ServicedAt });
        });

        shop.MapGet("/work-orders/{id:guid}/documents", async (Guid id, AppDbContext db) =>
        {
            if (!await db.WorkOrders.AnyAsync(x => x.Id == id)) return Results.NotFound();
            return Results.Ok(await db.WorkOrderDocuments.AsNoTracking().Where(x => x.WorkOrderId == id).OrderByDescending(x => x.CreatedAt)
                .Select(x => new DocumentDto(x.Id, x.FileName, x.ContentType, x.SizeBytes, x.Category, x.SharedWithOwner, x.CreatedAt)).ToListAsync());
        });

        shop.MapPost("/work-orders/{id:guid}/documents", async (Guid id, HttpRequest request, AppDbContext db, IDocumentStorage storage) =>
        {
            if (request.ContentLength > 10 * 1024 * 1024) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            var order = await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            var contentType = request.ContentType?.Split(';')[0].Trim().ToLowerInvariant() ?? "";
            if (contentType is not ("application/pdf" or "image/jpeg" or "image/png" or "image/webp")) return Results.BadRequest(new { message = "Yalnızca PDF, JPEG, PNG veya WebP dosyaları kabul edilir." });
            var fileName = Path.GetFileName(request.Query["fileName"].ToString()).Trim();
            if (string.IsNullOrWhiteSpace(fileName) || fileName.Length > 160) return Results.BadRequest(new { message = "Dosya adı geçersiz." });
            var category = request.Query["category"].ToString();
            if (category is not ("VehiclePhoto" or "Estimate" or "Report" or "Other")) category = "Other";
            var shared = bool.TryParse(request.Query["sharedWithOwner"], out var parsedShared) && parsedShared;
            string key; long size;
            try { (key, size) = await storage.SaveAsync(request.Body, contentType, request.HttpContext.RequestAborted); }
            catch (InvalidDataException ex)
            {
                return ex.Message.Contains("10 MB", StringComparison.OrdinalIgnoreCase)
                    ? Results.StatusCode(StatusCodes.Status413PayloadTooLarge)
                    : Results.BadRequest(new { message = ex.Message });
            }
            var document = new WorkOrderDocument { WorkOrderId = id, StorageKey = key, FileName = fileName, ContentType = contentType, SizeBytes = size, Category = category, SharedWithOwner = shared };
            try { db.WorkOrderDocuments.Add(document); await db.SaveChangesAsync(); }
            catch { storage.Delete(key); throw; }
            return Results.Created($"/api/v1/work-orders/{id}/documents/{document.Id}", new DocumentDto(document.Id, document.FileName, document.ContentType, document.SizeBytes, document.Category, document.SharedWithOwner, document.CreatedAt));
        });

        shop.MapGet("/work-orders/{id:guid}/documents/{documentId:guid}", async (Guid id, Guid documentId, AppDbContext db, IDocumentStorage storage) =>
        {
            var document = await db.WorkOrderDocuments.SingleOrDefaultAsync(x => x.WorkOrderId == id && x.Id == documentId);
            if (document is null) return Results.NotFound();
            var path = storage.GetPath(document.StorageKey);
            return File.Exists(path) ? Results.File(path, document.ContentType, document.FileName) : Results.NotFound();
        });

        shop.MapGet("/vehicles/{vehicleId:guid}/shared-history", async (Guid vehicleId, AppDbContext db, TenantScope scope) =>
        {
            var grant = await db.HistoryGrants.AsNoTracking().FirstOrDefaultAsync(x => x.VehicleId == vehicleId && x.ShopTenantId == scope.TenantId && x.RevokedAt == null && (x.ExpiresAt == null || x.ExpiresAt > DateTimeOffset.UtcNow) && db.VehicleOwnerships.Any(o => o.VehicleId == x.VehicleId && o.UserId == x.OwnerUserId && o.ValidTo == null));
            if (grant is null) return Results.Forbid();
            var rows = await (from r in db.SharedServiceRecords.IgnoreQueryFilters().AsNoTracking()
                              join b in db.Businesses.AsNoTracking() on r.TenantId equals b.Id
                              where r.VehicleId == vehicleId
                              orderby r.ServicedAt descending
                              select new { r.Id, shop = b.Name, r.Summary, r.Mileage, r.ServicedAt, documentsShared = grant.IncludeDocuments && r.DocumentsShared }).ToListAsync();
            return Results.Ok(rows);
        });

        shop.MapGet("/vehicles/{vehicleId:guid}/shared-history/{recordId:guid}/documents", async (Guid vehicleId, Guid recordId, AppDbContext db, TenantScope scope) =>
        {
            var grant = await db.HistoryGrants.AsNoTracking().AnyAsync(x => x.VehicleId == vehicleId && x.ShopTenantId == scope.TenantId && x.IncludeDocuments && x.RevokedAt == null && (x.ExpiresAt == null || x.ExpiresAt > DateTimeOffset.UtcNow) && db.VehicleOwnerships.Any(o => o.VehicleId == x.VehicleId && o.UserId == x.OwnerUserId && o.ValidTo == null));
            if (!grant) return Results.Forbid();
            var record = await db.SharedServiceRecords.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.Id == recordId && x.VehicleId == vehicleId && x.DocumentsShared);
            if (record is null) return Results.NotFound();
            return Results.Ok(await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().Where(x => x.TenantId == record.TenantId && x.WorkOrderId == record.WorkOrderId && x.SharedWithOwner)
                .Select(x => new DocumentDto(x.Id, x.FileName, x.ContentType, x.SizeBytes, x.Category, x.SharedWithOwner, x.CreatedAt)).ToListAsync());
        });

        shop.MapGet("/vehicles/{vehicleId:guid}/shared-history/{recordId:guid}/documents/{documentId:guid}", async (Guid vehicleId, Guid recordId, Guid documentId, AppDbContext db, TenantScope scope, IDocumentStorage storage) =>
        {
            var grant = await db.HistoryGrants.AsNoTracking().AnyAsync(x => x.VehicleId == vehicleId && x.ShopTenantId == scope.TenantId && x.IncludeDocuments && x.RevokedAt == null && (x.ExpiresAt == null || x.ExpiresAt > DateTimeOffset.UtcNow) && db.VehicleOwnerships.Any(o => o.VehicleId == x.VehicleId && o.UserId == x.OwnerUserId && o.ValidTo == null));
            if (!grant) return Results.Forbid();
            var record = await db.SharedServiceRecords.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.Id == recordId && x.VehicleId == vehicleId && x.DocumentsShared);
            if (record is null) return Results.NotFound();
            var document = await db.WorkOrderDocuments.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == record.TenantId && x.WorkOrderId == record.WorkOrderId && x.Id == documentId && x.SharedWithOwner);
            if (document is null) return Results.NotFound();
            var path = storage.GetPath(document.StorageKey);
            return File.Exists(path) ? Results.File(path, document.ContentType, document.FileName) : Results.NotFound();
        });

        shop.MapPost("/portal-invites", async (PortalInviteRequest request, AppDbContext db, TenantScope scope) =>
        {
            var email = AuthEndpoints.NormalizeEmail(request.Email);
            var linked = await db.CustomerVehicles.AnyAsync(x => x.CustomerId == request.CustomerId && x.VehicleId == request.VehicleId);
            if (!linked) return Results.BadRequest(new { message = "Araç bu müşteriye bağlı değil." });
            var customer = await db.Customers.SingleAsync(x => x.Id == request.CustomerId);
            if (customer.Email != null && customer.Email.ToLower() != email)
                return Results.BadRequest(new { message = "Davet e-postası müşteri kartındaki e-posta ile eşleşmiyor." });
            if (customer.Email is null)
            {
                customer.Email = email;
                db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Customer", EntityId = customer.Id, FieldName = "Email", BeforeValue = null, AfterValue = email, Reason = "Araç sahibi portal davetiyle e-posta doğrulandı." });
            }
            var raw = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            var invite = new PortalInvite { CustomerId = request.CustomerId, VehicleId = request.VehicleId, Email = email, TokenHash = AuthEndpoints.HashToken(raw), ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) };
            db.PortalInvites.Add(invite);
            await db.SaveChangesAsync();
            return Results.Ok(new { inviteId = invite.Id, token = raw, invite.ExpiresAt, message = "Bu bağlantıyı araç sahibine güvenli bir kanaldan iletin. Token yalnızca bu yanıtta gösterilir." });
        });
    }

    public static bool Allowed(WorkOrderStatus from, WorkOrderStatus to) => (from, to) switch
    {
        (WorkOrderStatus.Received, WorkOrderStatus.Diagnosis) => true,
        (WorkOrderStatus.Received, WorkOrderStatus.Cancelled) => true,
        (WorkOrderStatus.Diagnosis, WorkOrderStatus.AwaitingApproval or WorkOrderStatus.Approved or WorkOrderStatus.InProgress or WorkOrderStatus.Cancelled) => true,
        (WorkOrderStatus.AwaitingApproval, WorkOrderStatus.Approved or WorkOrderStatus.Cancelled) => true,
        (WorkOrderStatus.Approved, WorkOrderStatus.InProgress or WorkOrderStatus.Cancelled) => true,
        (WorkOrderStatus.InProgress, WorkOrderStatus.QualityCheck) => true,
        (WorkOrderStatus.QualityCheck, WorkOrderStatus.InProgress or WorkOrderStatus.Completed) => true,
        (WorkOrderStatus.Completed, WorkOrderStatus.Delivered) => true,
        _ => false
    };

    public static string NormalizePlate(string value) => new(value.Trim().Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
    private static string? NullIfEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record CustomerRequest(string Name, string? Phone, string? Email, string? Notes);
public sealed record CustomerUpdateRequest(string Name, string? Phone, string? Email, string Reason);
public sealed record CustomerDto(Guid Id, string Name, string? Phone, string? Email, string? Notes);
public sealed record VehicleRequest(Guid CustomerId, string Plate, string? Vin, string? Make, string? Model, int? ModelYear);
public sealed record PlateChangeRequest(string Plate, string Reason);
public sealed record VehicleDto(Guid Id, string Plate, string? Vin, string? Make, string? Model, int? ModelYear);
public sealed record VehicleTenantDto(Guid Id, Guid CustomerId, string Plate, string? Vin, string? Make, string? Model, int? ModelYear);
public sealed record WorkOrderLineRequest(WorkLineType Type, string Description, decimal Quantity, decimal UnitPrice, Guid? PartId);
public sealed record WorkOrderCreateRequest(Guid? CustomerId, Guid? VehicleId, int? Mileage, string? CustomerComplaint, string? DamageNotes, string? InternalNotes, List<WorkOrderLineRequest>? Lines, Guid? AssignedUserId = null, NewCustomerIntakeRequest? NewCustomer = null, NewVehicleIntakeRequest? NewVehicle = null);
public sealed record NewCustomerIntakeRequest(string Name, string? Phone, string? Email, string? Notes);
public sealed record NewVehicleIntakeRequest(string Plate, string? Vin, string? Make, string? Model, int? ModelYear);
public sealed record WorkOrderListDto(Guid Id, string Number, string Customer, string Plate, string? Make, string? Model, string Status, int? Mileage, DateTimeOffset OpenedAt, decimal Total, Guid? AssignedUserId);
public sealed record WorkOrderLineDto(Guid Id, string Type, string Description, decimal Quantity, decimal UnitPrice, Guid? PartId, bool StockDeducted);
public sealed record StatusHistoryDto(string? From, string To, string? Note, DateTimeOffset CreatedAt);
public sealed record WorkOrderDetailDto(Guid Id, string Number, string Status, CustomerDto Customer, VehicleDto Vehicle, int? Mileage, string? CustomerComplaint, string? DamageNotes, string? InternalNotes, DateTimeOffset OpenedAt, DateTimeOffset? CompletedAt, DateTimeOffset? DeliveredAt, Guid? AssignedUserId, string? AssignedUserName, List<WorkOrderLineDto> Lines, List<StatusHistoryDto> History);
public sealed record StatusChangeRequest(string Status, string? Note);
public sealed record QualityCheckItemUpdate(string Code, string Result, string? Note);
public sealed record QualityCheckUpdateRequest(List<QualityCheckItemUpdate> Items);
public sealed record QualityCheckItemDto(string Code, string Label, string Result, string? Note, Guid? CheckedByUserId, DateTimeOffset? CheckedAt);
public sealed record PublishHistoryRequest(string Summary, bool DocumentsShared = false);
public sealed record PortalInviteRequest(Guid CustomerId, Guid VehicleId, string Email);
public sealed record DocumentDto(Guid Id, string FileName, string ContentType, long SizeBytes, string Category, bool SharedWithOwner, DateTimeOffset CreatedAt);