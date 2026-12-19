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
    private static readonly System.Globalization.CultureInfo TurkishCulture = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");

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

        shop.MapGet("/customers", async (string? q, int? skip, int? take, AppDbContext db) =>
        {
            var query = db.Customers.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var search = q.Trim().ToLower();
                var plateSearch = NormalizePlate(q);
                var plateCustomerIds = plateSearch.Length < 4
                    ? db.CustomerVehicles.Where(_ => false).Select(x => x.CustomerId)
                    : db.CustomerVehicles.Where(link => db.Vehicles.Any(vehicle => vehicle.Id == link.VehicleId && vehicle.Plate.Replace(" ", "").ToUpper().Contains(plateSearch))).Select(x => x.CustomerId);
                query = query.Where(x => x.FirstName.ToLower().Contains(search) || x.LastName.ToLower().Contains(search)
                    || (x.CompanyName != null && x.CompanyName.ToLower().Contains(search))
                    || (x.Phone != null && x.Phone.Contains(search)) || (x.Email != null && x.Email.ToLower().Contains(search))
                    || plateCustomerIds.Contains(x.Id));
            }
            var pageSize = Math.Clamp(take ?? 100, 1, 500);
            var rows = await query.OrderBy(x => x.CompanyName).ThenBy(x => x.FirstName).ThenBy(x => x.LastName)
                .Skip(Math.Max(0, skip ?? 0)).Take(pageSize)
                .Select(x => new { x.Id, x.FirstName, x.LastName, x.CompanyName, x.Kind, x.TaxNumber, x.TaxOffice, x.ContactName, x.Phone, x.Email, x.Notes, x.AnonymizedAt, x.NotifyEmail, x.NotifySms }).ToListAsync();
            return Results.Ok(rows.Select(x => new CustomerDto(x.Id, x.FirstName, x.LastName, x.CompanyName, CustomerDisplayName(x.FirstName, x.LastName, x.CompanyName), x.Phone, x.Email, x.Notes, x.AnonymizedAt, x.Kind, x.TaxNumber, x.TaxOffice, x.ContactName, x.NotifyEmail, x.NotifySms)).ToList());
        });

        shop.MapPost("/customers", async (CustomerRequest request, AppDbContext db, TenantScope scope) =>
        {
            var firstName = request.FirstName?.Trim() ?? "";
            var lastName = request.LastName?.Trim() ?? "";
            var companyName = string.IsNullOrWhiteSpace(request.CompanyName) ? null : request.CompanyName.Trim();
            if (companyName is null && string.IsNullOrWhiteSpace(firstName)) return Results.BadRequest(new { message = "Müşteri adı veya firma adı gerekli." });
            if (firstName.Length > 80 || lastName.Length > 80 || (companyName?.Length ?? 0) > 160) return Results.BadRequest(new { message = "Ad ve soyad en fazla 80, firma adı 160 karakter olabilir." });
            var kind = NormalizeCustomerKind(request.Kind, companyName);
            if (kind == "Company" && companyName is null) return Results.BadRequest(new { message = "Firma kartı için firma adı gerekli." });
            var taxNumber = kind == "Company" ? NormalizeTaxNumber(request.TaxNumber) : null;
            if (taxNumber is not null && taxNumber.Length is not (10 or 11)) return Results.BadRequest(new { message = "Vergi numarası 10 veya 11 haneli olmalı." });
            var taxOffice = kind == "Company" ? NullIfEmpty(request.TaxOffice) : null;
            var contactName = kind == "Company" ? NullIfEmpty(request.ContactName) : null;
            if ((taxOffice?.Length ?? 0) > 100 || (contactName?.Length ?? 0) > 160) return Results.BadRequest(new { message = "Vergi dairesi en fazla 100, yetkili kişi 160 karakter olabilir." });
            if (taxNumber is not null && await db.Customers.AnyAsync(x => x.TaxNumber == taxNumber)) return Results.Conflict(new { message = "Bu vergi numarasıyla kayıtlı bir müşteri var." });
            var plate = string.IsNullOrWhiteSpace(request.Plate) ? null : NormalizePlate(request.Plate);
            if (plate is { Length: < 4 or > 20 }) return Results.BadRequest(new { message = "Plaka geçersiz." });
            if (request.ModelYear is int modelYear && (modelYear < 1950 || modelYear > DateTime.UtcNow.Year + 1))
                return Results.BadRequest(new { message = "Model yılı geçersiz." });

            var customer = new Customer { FirstName = firstName, LastName = lastName, CompanyName = companyName, Kind = kind, TaxNumber = taxNumber, TaxOffice = taxOffice, ContactName = contactName, Phone = request.Phone?.Trim(), Email = request.Email?.Trim().ToLowerInvariant(), Notes = request.Notes?.Trim(), NotifyEmail = request.NotifyEmail ?? true, NotifySms = request.NotifySms ?? true };
            db.Customers.Add(customer);

            if (plate is not null)
            {
                var activePlate = await db.VehiclePlateHistories.AsNoTracking().SingleOrDefaultAsync(x => x.Plate == plate && x.ValidTo == null);
                var vehicle = activePlate is null ? null : await db.Vehicles.SingleOrDefaultAsync(x => x.Id == activePlate.VehicleId);
                if (vehicle is null)
                {
                    vehicle = new Vehicle { Plate = plate, Vin = NullIfEmpty(request.Vin)?.ToUpperInvariant(), Make = NullIfEmpty(request.Make), Model = NullIfEmpty(request.Model), ModelYear = request.ModelYear };
                    db.Vehicles.Add(vehicle);
                    db.VehiclePlateHistories.Add(new VehiclePlateHistory { VehicleId = vehicle.Id, Plate = plate, ChangedByUserId = scope.UserId });
                }
                else
                {
                    vehicle.Vin ??= NullIfEmpty(request.Vin)?.ToUpperInvariant();
                    vehicle.Make ??= NullIfEmpty(request.Make);
                    vehicle.Model ??= NullIfEmpty(request.Model);
                    vehicle.ModelYear ??= request.ModelYear;
                }
                db.CustomerVehicles.Add(new CustomerVehicle { CustomerId = customer.Id, VehicleId = vehicle.Id });
            }

            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/customers/{customer.Id}", new CustomerDto(customer.Id, customer.FirstName, customer.LastName, customer.CompanyName, customer.Name, customer.Phone, customer.Email, customer.Notes, customer.AnonymizedAt, customer.Kind, customer.TaxNumber, customer.TaxOffice, customer.ContactName, customer.NotifyEmail, customer.NotifySms));
        });

        shop.MapPut("/customers/{id:guid}", async (Guid id, CustomerUpdateRequest request, AppDbContext db, TenantScope scope) =>
        {
            var customer = await db.Customers.SingleOrDefaultAsync(x => x.Id == id);
            if (customer is null) return Results.NotFound();
            if (customer.AnonymizedAt is not null) return Results.Conflict(new { message = "Anonimleştirilmiş müşteri kartı değiştirilemez. Yeni servis için yeni bir müşteri kartı oluşturun." });
            var firstName = request.FirstName?.Trim() ?? "";
            var lastName = request.LastName?.Trim() ?? "";
            var companyName = string.IsNullOrWhiteSpace(request.CompanyName) ? null : request.CompanyName.Trim();
            if (companyName is null && string.IsNullOrWhiteSpace(firstName)) return Results.BadRequest(new { message = "Müşteri adı veya firma adı gerekli." });
            if (firstName.Length > 80 || lastName.Length > 80 || (companyName?.Length ?? 0) > 160) return Results.BadRequest(new { message = "Ad ve soyad en fazla 80, firma adı 160 karakter olabilir." });
            var kind = NormalizeCustomerKind(request.Kind, companyName);
            if (kind == "Company" && companyName is null) return Results.BadRequest(new { message = "Firma kartı için firma adı gerekli." });
            var taxNumber = kind == "Company" ? NormalizeTaxNumber(request.TaxNumber) : null;
            if (taxNumber is not null && taxNumber.Length is not (10 or 11)) return Results.BadRequest(new { message = "Vergi numarası 10 veya 11 haneli olmalı." });
            var taxOffice = kind == "Company" ? NullIfEmpty(request.TaxOffice) : null;
            var contactName = kind == "Company" ? NullIfEmpty(request.ContactName) : null;
            if ((taxOffice?.Length ?? 0) > 100 || (contactName?.Length ?? 0) > 160) return Results.BadRequest(new { message = "Vergi dairesi en fazla 100, yetkili kişi 160 karakter olabilir." });
            if (taxNumber is not null && await db.Customers.AnyAsync(x => x.TaxNumber == taxNumber && x.Id != id)) return Results.Conflict(new { message = "Bu vergi numarasıyla kayıtlı başka bir müşteri var." });
            var before = $"{customer.Name}|{customer.Phone}|{customer.Email}";
            customer.FirstName = firstName; customer.LastName = lastName; customer.CompanyName = companyName;
            customer.Kind = kind; customer.TaxNumber = taxNumber; customer.TaxOffice = taxOffice; customer.ContactName = contactName;
            if (request.NotifyEmail is bool notifyEmail) customer.NotifyEmail = notifyEmail;
            if (request.NotifySms is bool notifySms) customer.NotifySms = notifySms;
            customer.Phone = request.Phone?.Trim(); customer.Email = request.Email?.Trim().ToLowerInvariant();
            db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Customer", EntityId = id, FieldName = "Contact", BeforeValue = before, AfterValue = $"{customer.Name}|{customer.Phone}|{customer.Email}", Reason = request.Reason.Trim() });
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        shop.MapGet("/vehicles", async (string? q, int? skip, int? take, AppDbContext db) =>
        {
            var local = db.CustomerVehicles.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var search = NormalizePlate(q);
                var matches = await db.Vehicles.AsNoTracking().Where(v => v.Plate.Replace(" ", "").ToUpper().Contains(search) || (v.Vin != null && v.Vin.ToUpper().Contains(q.Trim().ToUpper()))).Select(v => v.Id).ToListAsync();
                local = local.Where(x => matches.Contains(x.VehicleId));
            }
            var pageSize = Math.Clamp(take ?? 100, 1, 500);
            var rows = await (from link in local
                                     join vehicle in db.Vehicles.AsNoTracking() on link.VehicleId equals vehicle.Id
                                     orderby vehicle.Plate
                                     select new VehicleTenantDto(vehicle.Id, link.CustomerId, vehicle.Plate, vehicle.Vin, vehicle.Make, vehicle.Model, vehicle.ModelYear))
                .Distinct().Skip(Math.Max(0, skip ?? 0)).Take(pageSize).ToListAsync();
            var warranties = await Warranty.ForVehiclesAsync(db, rows.Select(x => x.Id).Distinct().ToList(), DateTimeOffset.UtcNow);
            return Results.Ok(rows.Select(x => x with { Warranty = warranties.GetValueOrDefault(x.Id) }));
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
            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync(ct);
            var inventoryEnabled = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory);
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
            if (hasNewCustomer && string.IsNullOrWhiteSpace(request.NewCustomer!.FirstName) && string.IsNullOrWhiteSpace(request.NewCustomer!.CompanyName)) errors["newCustomer.name"] = ["Müşteri adı veya firma adı gerekli."];
            if (hasNewVehicle && NormalizePlate(request.NewVehicle!.Plate).Length < 4) errors["newVehicle.plate"] = ["Plaka geçersiz."];
            if (request.Mileage < 0) errors["mileage"] = ["Kilometre sıfırdan küçük olamaz."];
            if (!string.IsNullOrWhiteSpace(request.MileageOverrideReason) && request.MileageOverrideReason.Trim().Length > 500) errors["mileageOverrideReason"] = ["Düzeltme gerekçesi 500 karakteri aşmamalı."];
            if (lines.Count is < 1 or > 100) errors["lines"] = ["İş emrinde 1–100 arası işçilik/parça satırı bulunmalı."];
            else if (lines.Any(x => !Enum.IsDefined(x.Type) || string.IsNullOrWhiteSpace(x.Description) || x.Quantity <= 0 || x.UnitPrice < 0 || (x.Type == WorkLineType.Part && x.PartId is null && inventoryEnabled)))
                errors["lines"] = ["Her satırda geçerli tür, açıklama, pozitif miktar ve sıfırdan küçük olmayan fiyat bulunmalı. Stok takibi açıkken parça satırında stok kartı seçilmeli."];
            else if (!inventoryEnabled && lines.Any(x => x.PartId is not null))
                errors["lines"] = ["Stok takibi bu planda kapalı. Parçayı açıklama olarak yazın; stok kartı seçilemez."];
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
                customer = new Customer
                {
                    FirstName = NullIfEmpty(draft.FirstName) ?? "", LastName = NullIfEmpty(draft.LastName) ?? "", CompanyName = NullIfEmpty(draft.CompanyName),
                    Phone = NullIfEmpty(draft.Phone), Email = NullIfEmpty(draft.Email)?.ToLowerInvariant(), Notes = NullIfEmpty(draft.Notes)
                };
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

            int? previousMileage = await db.VehicleMileageReadings.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.VehicleId == vehicle.Id).OrderByDescending(x => x.CreatedAt).Select(x => (int?)x.Mileage).FirstOrDefaultAsync(ct);
            if (previousMileage is null)
                previousMileage = await db.WorkOrders.IgnoreQueryFilters().AsNoTracking().Where(x => x.VehicleId == vehicle.Id && x.Mileage != null)
                    .OrderByDescending(x => x.OpenedAt).Select(x => x.Mileage).FirstOrDefaultAsync(ct);
            var isMileageOverride = request.Mileage is int requestedMileage && previousMileage is int previous && requestedMileage < previous;
            if (isMileageOverride && string.IsNullOrWhiteSpace(request.MileageOverrideReason))
            {
                await tx.RollbackAsync(ct);
                return Results.Conflict(new { code = "odometer_decrease", message = $"Girilen kilometre önceki kayıttan düşük. Son kayıt: {previousMileage:N0} km. Sayaç değişimi veya kayıt düzeltmesi varsa işletme sahibi/yönetici gerekçeyle onaylamalı.", previousMileage, requestedMileage = request.Mileage });
            }
            if (isMileageOverride)
            {
                var canOverride = await db.Memberships.AnyAsync(x => x.UserId == scope.UserId && x.IsActive && (x.Role == "Owner" || x.Role == "Manager"), ct);
                if (!canOverride)
                {
                    await tx.RollbackAsync(ct);
                    return Results.Json(new { code = "odometer_override_forbidden", message = "Kilometre düzeltmesini yalnızca işletme sahibi veya yönetici gerekçe yazarak onaylayabilir.", previousMileage, requestedMileage = request.Mileage }, statusCode: StatusCodes.Status403Forbidden);
                }
            }
            else if (!string.IsNullOrWhiteSpace(request.MileageOverrideReason))
            {
                await tx.RollbackAsync(ct);
                return Results.BadRequest(new { code = "odometer_override_not_needed", message = "Düzeltme gerekçesi yalnızca önceki kilometreden düşük değer için kullanılabilir." });
            }

            var partIds = lines.Where(x => x.PartId.HasValue).Select(x => x.PartId!.Value).Distinct().ToList();
            if (partIds.Count > 0 && await db.InventoryParts.CountAsync(x => partIds.Contains(x.Id), ct) != partIds.Count)
            {
                await tx.RollbackAsync(ct);
                return Results.BadRequest(new { message = "İş emrindeki stok parçalarından biri bu işletmede bulunamadı.", errors = new { lines = new[] { "Stok parçasını yeniden seçin." } } });
            }
            var singleUserPlan = SubscriptionPlans.MaxUsersFor(subscription?.PlanCode) == 1
                || await db.Memberships.CountAsync(x => x.IsActive, ct) == 1;
            var assignedUserId = singleUserPlan ? scope.UserId : request.AssignedUserId;
            if (assignedUserId is Guid assigned && !await db.Memberships.AnyAsync(x => x.UserId == assigned && x.IsActive && (x.Role == "Technician" || x.Role == "Owner" || x.Role == "Manager"), ct))
            {
                await tx.RollbackAsync(ct);
                return Results.BadRequest(new { message = "Atanan usta bu işletmede etkin bir teknisyen, yönetici veya hesap sahibi değil.", errors = new { assignedUserId = new[] { "Etkin bir teknisyen seçin." } } });
            }

            var order = new WorkOrder
            {
                Number = await WorkOrderNumbering.NextAsync(db, scope.TenantId, ct), IntakeIdempotencyKey = key, IntakePayloadHash = key is null ? null : payloadHash,
                CustomerId = customer.Id, VehicleId = vehicle.Id, AssignedUserId = assignedUserId,
                Mileage = request.Mileage, CustomerComplaint = NullIfEmpty(request.CustomerComplaint), DamageNotes = NullIfEmpty(request.DamageNotes), InternalNotes = NullIfEmpty(request.InternalNotes),
                Lines = lines.Select(x => new WorkOrderLine { Type = x.Type, Description = x.Description.Trim(), Quantity = x.Quantity, UnitPrice = x.UnitPrice, PartId = x.PartId }).ToList()
            };
            db.WorkOrders.Add(order);
            if (order.Mileage is int recordedMileage)
            {
                db.VehicleMileageReadings.Add(new VehicleMileageReading
                {
                    VehicleId = vehicle.Id, WorkOrderId = order.Id, Mileage = recordedMileage,
                    IsManagerOverride = isMileageOverride,
                    OverrideReason = isMileageOverride ? request.MileageOverrideReason!.Trim() : null
                });
                if (isMileageOverride)
                    db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Vehicle", EntityId = vehicle.Id, FieldName = "Mileage", BeforeValue = previousMileage?.ToString(), AfterValue = recordedMileage.ToString(), Reason = request.MileageOverrideReason!.Trim() });
            }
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

        // Correct order-level information after intake. Mileage is kept in sync with the vehicle's
        // odometer reading, and odometer decreases still require an owner/manager override reason.
        shop.MapPut("/work-orders/{id:guid}", async (Guid id, WorkOrderUpdateRequest request, AppDbContext db, TenantScope scope, CancellationToken ct) =>
        {
            var order = await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == id, ct);
            if (order is null) return Results.NotFound();
            if (order.Status is WorkOrderStatus.Delivered or WorkOrderStatus.Cancelled)
                return Results.Conflict(new { message = "Teslim edilen veya iptal edilen iş emrinin bilgileri düzenlenemez." });

            var complaint = NullIfEmpty(request.CustomerComplaint);
            var damageNotes = NullIfEmpty(request.DamageNotes);
            var internalNotes = NullIfEmpty(request.InternalNotes);
            var changeReason = NullIfEmpty(request.ChangeReason);
            var mileageReason = NullIfEmpty(request.MileageOverrideReason);
            if ((complaint?.Length ?? 0) > 2000 || (damageNotes?.Length ?? 0) > 2000 || (internalNotes?.Length ?? 0) > 2000)
                return Results.BadRequest(new { message = "Şikâyet, hasar ve servis içi not alanları en fazla 2000 karakter olabilir." });
            if ((changeReason?.Length ?? 0) > 500 || (mileageReason?.Length ?? 0) > 500)
                return Results.BadRequest(new { message = "Değişiklik gerekçesi 500 karakteri aşmamalı." });
            if (request.Mileage is < 0)
                return Results.BadRequest(new { message = "Kilometre sıfırdan küçük olamaz." });

            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync(ct);
            var singleUserPlan = SubscriptionPlans.MaxUsersFor(subscription?.PlanCode) == 1
                || await db.Memberships.CountAsync(x => x.IsActive, ct) == 1;
            var assignedUserId = singleUserPlan ? scope.UserId : request.AssignedUserId;
            if (assignedUserId is Guid assigned && !await db.Memberships.AnyAsync(x => x.UserId == assigned && x.IsActive && (x.Role == "Technician" || x.Role == "Owner" || x.Role == "Manager"), ct))
                return Results.BadRequest(new { message = "Atanan usta bu işletmede etkin bir teknisyen, yönetici veya hesap sahibi değil.", errors = new { assignedUserId = new[] { "Etkin bir teknisyen seçin." } } });

            var newMileage = request.Mileage ?? order.Mileage;
            var mileageChanged = newMileage != order.Mileage;
            var isMileageOverride = false;

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);

            if (mileageChanged && newMileage is int requestedMileage)
            {
                // The order's own current mileage is the baseline when correcting it; later
                // readings for the same vehicle (another visit) are an even higher baseline.
                int? previousMileage = order.Mileage;
                var otherReadingMileage = await db.VehicleMileageReadings.AsNoTracking()
                    .Where(x => x.VehicleId == order.VehicleId && x.WorkOrderId != order.Id)
                    .OrderByDescending(x => x.CreatedAt).Select(x => (int?)x.Mileage).FirstOrDefaultAsync(ct);
                if (otherReadingMileage is int otherReading && (previousMileage is null || otherReading > previousMileage))
                    previousMileage = otherReading;
                if (previousMileage is null)
                    previousMileage = await db.WorkOrders.AsNoTracking()
                        .Where(x => x.VehicleId == order.VehicleId && x.Id != order.Id && x.Mileage != null)
                        .OrderByDescending(x => x.OpenedAt).Select(x => x.Mileage).FirstOrDefaultAsync(ct);

                isMileageOverride = previousMileage is int previous && requestedMileage < previous;
                if (isMileageOverride)
                {
                    if (string.IsNullOrWhiteSpace(mileageReason))
                        return Results.Conflict(new
                        {
                            code = "odometer_decrease",
                            message = $"Girilen kilometre önceki kayıttan düşük. Son kayıt: {previousMileage:N0} km. Sayaç değişimi veya kayıt düzeltmesi varsa işletme sahibi/yönetici gerekçeyle onaylamalı.",
                            previousMileage,
                            requestedMileage
                        });
                    var canOverride = await db.Memberships.AnyAsync(x => x.UserId == scope.UserId && x.IsActive && (x.Role == "Owner" || x.Role == "Manager"), ct);
                    if (!canOverride)
                        return Results.Json(new { code = "odometer_override_forbidden", message = "Kilometre düzeltmesini yalnızca işletme sahibi veya yönetici gerekçe yazarak onaylayabilir.", previousMileage, requestedMileage }, statusCode: StatusCodes.Status403Forbidden);
                }
            }

            var reason = changeReason ?? "İş emri bilgileri güncellendi.";
            void AddChangeAudit(string field, string? before, string? after, string? auditReason = null)
            {
                db.AuditEvents.Add(new AuditEvent
                {
                    TenantId = scope.TenantId,
                    UserId = scope.UserId,
                    EntityType = "WorkOrder",
                    EntityId = order.Id,
                    FieldName = field,
                    BeforeValue = before,
                    AfterValue = after,
                    Reason = auditReason ?? reason
                });
            }

            var assigneeIds = new[] { order.AssignedUserId, assignedUserId }.Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToList();
            var assigneeNames = assigneeIds.Count == 0
                ? new Dictionary<Guid, string>()
                : await db.Users.AsNoTracking().Where(x => assigneeIds.Contains(x.Id))
                    .Select(x => new { x.Id, x.FirstName, x.LastName })
                    .ToDictionaryAsync(x => x.Id, x => $"{x.FirstName} {x.LastName}".Trim(), ct);

            if (mileageChanged && newMileage is int mileage)
            {
                var reading = await db.VehicleMileageReadings.SingleOrDefaultAsync(x => x.WorkOrderId == order.Id, ct);
                if (reading is null)
                {
                    reading = new VehicleMileageReading { VehicleId = order.VehicleId, WorkOrderId = order.Id };
                    db.VehicleMileageReadings.Add(reading);
                }
                reading.Mileage = mileage;
                reading.IsManagerOverride = isMileageOverride;
                reading.OverrideReason = isMileageOverride ? mileageReason : null;

                var sharedRecords = await db.SharedServiceRecords.Where(x => x.WorkOrderId == order.Id).ToListAsync(ct);
                foreach (var record in sharedRecords) record.Mileage = mileage;

                AddChangeAudit("Mileage", order.Mileage?.ToString(), mileage.ToString(), isMileageOverride ? mileageReason : reason);
                order.Mileage = mileage;
            }

            if (order.CustomerComplaint != complaint)
            {
                AddChangeAudit("CustomerComplaint", order.CustomerComplaint, complaint);
                order.CustomerComplaint = complaint;
            }
            if (order.DamageNotes != damageNotes)
            {
                AddChangeAudit("DamageNotes", order.DamageNotes, damageNotes);
                order.DamageNotes = damageNotes;
            }
            if (order.InternalNotes != internalNotes)
            {
                AddChangeAudit("InternalNotes", order.InternalNotes, internalNotes);
                order.InternalNotes = internalNotes;
            }
            if (order.AssignedUserId != assignedUserId)
            {
                var beforeName = order.AssignedUserId is Guid oldId && assigneeNames.TryGetValue(oldId, out var oldName) ? oldName : null;
                var afterName = assignedUserId is Guid newId && assigneeNames.TryGetValue(newId, out var newName) ? newName : null;
                AddChangeAudit("AssignedUser", beforeName ?? "Atanmadı", afterName ?? "Atanmadı");
                order.AssignedUserId = assignedUserId;
            }

            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            var assignedUserName = order.AssignedUserId is Guid currentId && assigneeNames.TryGetValue(currentId, out var currentName) ? currentName : null;
            return Results.Ok(new { order.Id, order.Mileage, order.CustomerComplaint, order.DamageNotes, order.InternalNotes, order.AssignedUserId, assignedUserName });
        });

        // Add a new labor/part line to an existing work order. Multiple parts are common in one visit,
        // so the detail screen can append lines without reopening the intake form.
        shop.MapPost("/work-orders/{id:guid}/lines", async (Guid id, WorkOrderLineRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status is WorkOrderStatus.Completed or WorkOrderStatus.Delivered or WorkOrderStatus.Cancelled)
                return Results.Conflict(new { message = "Tamamlanan, teslim edilen veya iptal edilen iş emrine yeni kalem eklenemez." });
            if (order.Lines.Count >= 100)
                return Results.Conflict(new { message = "Bir iş emrinde en fazla 100 kalem olabilir." });

            var description = request.Description?.Trim();
            if (!Enum.IsDefined(request.Type) || string.IsNullOrWhiteSpace(description) || description.Length > 500 || request.Quantity <= 0 || request.UnitPrice < 0)
                return Results.BadRequest(new { message = "Geçerli kalem türü, açıklama, sıfırdan büyük miktar ve negatif olmayan birim fiyat girin." });

            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var inventoryEnabled = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory);
            if (request.Type == WorkLineType.Part && request.PartId is null && inventoryEnabled)
                return Results.BadRequest(new { message = "Stok takibi açıkken parça satırı için stok kartı seçin." });
            if (request.Type == WorkLineType.Part && request.PartId is not null && !inventoryEnabled)
                return Results.BadRequest(new { message = "Stok takibi bu planda kapalı. Parçayı açıklama olarak yazın." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            InventoryPart? part = null;
            if (request.Type == WorkLineType.Part && request.PartId is Guid partId)
            {
                part = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == partId);
                if (part is null) return Results.BadRequest(new { message = "Seçilen stok parçası bu işletmede bulunamadı." });
            }

            var deductNow = part is not null && order.Status is WorkOrderStatus.InProgress or WorkOrderStatus.QualityCheck;
            var branchAvailable = part is null ? 0m : await BranchStockLedger.AvailableAsync(db, order.BranchId, part.Id);
            if (deductNow && branchAvailable < request.Quantity)
                return Results.Conflict(new
                {
                    code = "insufficient_stock",
                    message = $"{part!.Name} için bu şubede yeterli stok yok. Mevcut: {branchAvailable:0.###}, gerekli: {request.Quantity:0.###}.",
                    stockShortages = new[] { new StockShortageDto(part.Id, part.Name, request.Quantity, branchAvailable, Math.Max(0, request.Quantity - branchAvailable), order.Id) }
                });

            var line = new WorkOrderLine
            {
                WorkOrderId = id,
                Type = request.Type,
                Description = description,
                Quantity = request.Quantity,
                UnitPrice = request.UnitPrice,
                PartId = part?.Id,
                StockDeducted = deductNow
            };
            db.WorkOrderLines.Add(line);
            if (deductNow)
            {
                await BranchStockLedger.ApplyAsync(db, order.BranchId, part!, -request.Quantity);
                db.StockMovements.Add(new StockMovement
                {
                    PartId = part!.Id,
                    WorkOrderId = order.Id,
                    WorkOrderLineId = line.Id,
                    QuantityDelta = -request.Quantity,
                    Reason = $"İş emri {order.Number} ek parça",
                    IdempotencyKey = $"order-line:{line.Id}"
                });
            }
            var auditReason = $"İş emri {order.Number} için iş kalemi eklendi.";
            if (deductNow)
                auditReason += $" {part!.Name} stoğundan {request.Quantity.ToString("0.###", TurkishCulture)} düşüldü.";
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId,
                UserId = scope.UserId,
                EntityType = "WorkOrder",
                EntityId = order.Id,
                FieldName = "LineAdded",
                AfterValue = DescribeLine(line, part),
                Reason = auditReason
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/v1/work-orders/{id}/lines/{line.Id}", new WorkOrderLineDto(line.Id, line.Type.ToString(), line.Description, line.Quantity, line.UnitPrice, line.PartId, line.StockDeducted));
        });

        // Edit a line in place. Quantities, prices and the selected stock part can change while the
        // order is open; stock is restored/re-deducted inside one serializable transaction so the
        // inventory never drifts from the line total.
        shop.MapPut("/work-orders/{id:guid}/lines/{lineId:guid}", async (Guid id, Guid lineId, WorkOrderLineRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status is WorkOrderStatus.Completed or WorkOrderStatus.Delivered or WorkOrderStatus.Cancelled)
                return Results.Conflict(new { message = "Tamamlanan, teslim edilen veya iptal edilen iş emrinde kalem düzenlenemez." });
            var line = order.Lines.SingleOrDefault(x => x.Id == lineId);
            if (line is null) return Results.NotFound();

            var description = request.Description?.Trim();
            if (!Enum.IsDefined(request.Type) || string.IsNullOrWhiteSpace(description) || description.Length > 500 || request.Quantity <= 0 || request.UnitPrice < 0)
                return Results.BadRequest(new { message = "Geçerli kalem türü, açıklama, sıfırdan büyük miktar ve negatif olmayan birim fiyat girin." });

            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var inventoryEnabled = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory);
            if (request.Type == WorkLineType.Part && request.PartId is null && inventoryEnabled)
                return Results.BadRequest(new { message = "Stok takibi açıkken parça satırı için stok kartı seçin." });
            if (request.Type == WorkLineType.Part && request.PartId is not null && !inventoryEnabled)
                return Results.BadRequest(new { message = "Stok takibi bu planda kapalı. Parçayı açıklama olarak yazın." });

            var requestedPartId = request.Type == WorkLineType.Part ? request.PartId : null;
            if (line.Type == request.Type && line.Description == description && line.Quantity == request.Quantity && line.UnitPrice == request.UnitPrice && line.PartId == requestedPartId)
                return Results.Ok(new WorkOrderLineDto(line.Id, line.Type.ToString(), line.Description, line.Quantity, line.UnitPrice, line.PartId, line.StockDeducted));

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

            InventoryPart? newPart = null;
            if (request.Type == WorkLineType.Part && request.PartId is Guid partId)
            {
                newPart = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == partId);
                if (newPart is null) return Results.BadRequest(new { message = "Seçilen stok parçası bu işletmede bulunamadı." });
            }

            InventoryPart? oldPart = null;
            if (line.PartId is Guid oldPartId)
                oldPart = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == oldPartId);
            var beforeValue = DescribeLine(line, oldPart);
            var oldQuantity = line.Quantity;

            var movement = await db.StockMovements.SingleOrDefaultAsync(x => x.WorkOrderLineId == line.Id);
            if (line.StockDeducted && oldPart is not null)
                await BranchStockLedger.ApplyAsync(db, order.BranchId, oldPart, oldQuantity);

            var deductNow = newPart is not null && order.Status is WorkOrderStatus.InProgress or WorkOrderStatus.QualityCheck;
            var branchAvailable = newPart is null ? 0m : await BranchStockLedger.AvailableAsync(db, order.BranchId, newPart.Id);
            if (deductNow && branchAvailable < request.Quantity)
                return Results.Conflict(new
                {
                    code = "insufficient_stock",
                    message = $"{newPart!.Name} için bu şubede yeterli stok yok. Mevcut: {branchAvailable:0.###}, gerekli: {request.Quantity:0.###}.",
                    stockShortages = new[] { new StockShortageDto(newPart.Id, newPart.Name, request.Quantity, branchAvailable, Math.Max(0, request.Quantity - branchAvailable), order.Id) }
                });

            var stockNotes = new List<string>();
            if (line.StockDeducted && oldPart is not null)
                stockNotes.Add($"{oldPart.Name} stoğuna {oldQuantity.ToString("0.###", TurkishCulture)} geri eklendi.");

            if (deductNow)
            {
                await BranchStockLedger.ApplyAsync(db, order.BranchId, newPart!, -request.Quantity);
                stockNotes.Add($"{newPart!.Name} stoğundan {request.Quantity.ToString("0.###", TurkishCulture)} düşüldü.");
                if (movement is null)
                {
                    movement = new StockMovement { WorkOrderId = order.Id, WorkOrderLineId = line.Id, IdempotencyKey = $"order-line:{line.Id}" };
                    db.StockMovements.Add(movement);
                }
                movement.PartId = newPart.Id;
                movement.QuantityDelta = -request.Quantity;
                movement.Reason = $"İş emri {order.Number} kalem güncellemesi";
            }
            else if (movement is not null)
            {
                db.StockMovements.Remove(movement);
            }

            line.Type = request.Type;
            line.Description = description;
            line.Quantity = request.Quantity;
            line.UnitPrice = request.UnitPrice;
            line.PartId = newPart?.Id;
            line.StockDeducted = deductNow;

            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId,
                UserId = scope.UserId,
                EntityType = "WorkOrder",
                EntityId = order.Id,
                FieldName = "LineUpdated",
                BeforeValue = beforeValue,
                AfterValue = DescribeLine(line, newPart),
                Reason = $"İş emri {order.Number} kalemi güncellendi. {string.Join(' ', stockNotes)}".Trim()
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new WorkOrderLineDto(line.Id, line.Type.ToString(), line.Description, line.Quantity, line.UnitPrice, line.PartId, line.StockDeducted));
        });

        // Removing a line also rolls back any stock it already consumed, so a mistaken part entry
        // does not leave the inventory permanently short.
        shop.MapDelete("/work-orders/{id:guid}/lines/{lineId:guid}", async (Guid id, Guid lineId, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status is WorkOrderStatus.Completed or WorkOrderStatus.Delivered or WorkOrderStatus.Cancelled)
                return Results.Conflict(new { message = "Tamamlanan, teslim edilen veya iptal edilen iş emrinden kalem silinemez." });
            var line = order.Lines.SingleOrDefault(x => x.Id == lineId);
            if (line is null) return Results.NotFound();

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            InventoryPart? part = null;
            if (line.PartId is Guid partId)
                part = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == partId);
            var beforeValue = DescribeLine(line, part);
            var stockRestored = line.StockDeducted && part is not null;
            if (stockRestored)
                await BranchStockLedger.ApplyAsync(db, order.BranchId, part!, line.Quantity);
            var movement = await db.StockMovements.SingleOrDefaultAsync(x => x.WorkOrderLineId == line.Id);
            if (movement is not null) db.StockMovements.Remove(movement);
            db.WorkOrderLines.Remove(line);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId,
                UserId = scope.UserId,
                EntityType = "WorkOrder",
                EntityId = order.Id,
                FieldName = "LineDeleted",
                BeforeValue = beforeValue,
                Reason = $"İş emri {order.Number} kaleminden silindi.{(stockRestored ? $" {part!.Name} stoğuna {line.Quantity.ToString("0.###", TurkishCulture)} geri eklendi." : string.Empty)}"
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });

        // Plate-first intake: the service can open a job immediately without a pre-existing customer
        // account, then hand the owner a one-time claim link for the digital service history.
        // Partial collection against an open order. The remaining balance is posted
        // automatically when the vehicle is delivered, so money is never double-counted.
        shop.MapPost("/work-orders/{id:guid}/payments", async (Guid id, WorkOrderPaymentRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status == WorkOrderStatus.Cancelled) return Results.Conflict(new { message = "İptal edilen iş emrine tahsilat eklenemez." });
            if (request.Amount <= 0) return Results.BadRequest(new { message = "Tahsilat tutarı sıfırdan büyük olmalıdır." });
            if (!PaymentMethods.IsValid(request.PaymentMethod)) return Results.BadRequest(new { message = "Ödeme yöntemi seçin." });
            if ((request.Note?.Trim().Length ?? 0) > 500) return Results.BadRequest(new { message = "Tahsilat notu en fazla 500 karakter olabilir." });
            var total = order.Lines.Sum(x => x.Quantity * x.UnitPrice);
            var collected = await db.CashEntries.Where(x => x.WorkOrderId == id && x.Type == "Income").SumAsync(x => (decimal?)x.Amount) ?? 0;
            var remaining = Math.Max(0, total - collected);
            if (remaining <= 0) return Results.Conflict(new { message = "Bu iş emrinin tutarı zaten tahsil edilmiş." });
            if (request.Amount > remaining) return Results.BadRequest(new { message = $"Tahsilat kalan tutarı aşamaz. Kalan: {remaining:N2} TL." });
            var entry = new CashEntry
            {
                Type = "Income",
                Category = "Servis tahsilatı",
                Description = $"{order.Number} · kısmi tahsilat{(string.IsNullOrWhiteSpace(request.Note) ? "" : $" · {request.Note.Trim()}")}",
                Amount = request.Amount,
                EntryDate = request.EntryDate ?? LocalDate(DateTimeOffset.UtcNow),
                WorkOrderId = order.Id,
                BranchId = order.BranchId,
                PaymentMethod = request.PaymentMethod,
                SourceKey = $"work-order-payment:{Guid.NewGuid():N}"
            };
            db.CashEntries.Add(entry);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "WorkOrder", EntityId = order.Id,
                FieldName = "Payment", AfterValue = $"{request.Amount:N2} TL · {PaymentMethods.LabelOf(request.PaymentMethod)}",
                Reason = string.IsNullOrWhiteSpace(request.Note) ? "Kısmi tahsilat kaydedildi." : request.Note.Trim()
            });
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/cash-entries/{entry.Id}", new { entry.Id, entry.Amount, entry.PaymentMethod, collected = collected + request.Amount, remaining = remaining - request.Amount });
        }).RequireAuthorization("Finance");

        // Warranty can be corrected after delivery (forgotten terms, typo) by owner/manager.
        shop.MapPut("/work-orders/{id:guid}/warranty", async (Guid id, WarrantyUpdateRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.DeliveredAt is null) return Results.Conflict(new { message = "Garanti yalnızca teslim edilen iş emrine kaydedilebilir." });
            if (request.Months is < 0 or > 120 || request.KmLimit is < 0 or > 1_000_000)
                return Results.BadRequest(new { message = "Garanti süresi 0–120 ay, kilometre limiti 0–1.000.000 arasında olmalı." });
            var before = $"{(order.WarrantyMonths is int m ? $"{m} ay" : "süre yok")} · {(order.WarrantyKmLimit is int k ? $"{k:N0} km" : "km limiti yok")}";
            order.WarrantyMonths = request.Months is int months && months > 0 ? months : null;
            order.WarrantyKmLimit = request.KmLimit is int km && km > 0 ? km : null;
            order.WarrantyStartMileage = order.WarrantyKmLimit is not null
                ? order.WarrantyStartMileage ?? order.Mileage ?? await db.VehicleMileageReadings.Where(x => x.VehicleId == order.VehicleId).MaxAsync(x => (int?)x.Mileage)
                : null;
            order.WarrantyEndsAt = order.WarrantyMonths is int duration ? order.DeliveredAt.Value.AddMonths(duration) : null;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "WorkOrder", EntityId = order.Id,
                FieldName = "Warranty", BeforeValue = before,
                AfterValue = $"{(order.WarrantyMonths is int newMonths ? $"{newMonths} ay" : "süre yok")} · {(order.WarrantyKmLimit is int newKm ? $"{newKm:N0} km" : "km limiti yok")}",
                Reason = "Garanti bilgisi güncellendi."
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { order.Id, order.WarrantyMonths, order.WarrantyKmLimit, order.WarrantyEndsAt });
        }).RequireAuthorization("Manager");

        shop.MapPost("/work-orders/quick-intake", async (QuickIntakeRequest request, AppDbContext db, TenantScope scope) =>
        {
            var plate = NormalizePlate(request.Plate ?? "");
            var email = string.IsNullOrWhiteSpace(request.Email) ? null : AuthEndpoints.NormalizeEmail(request.Email);
            var phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();
            var customerName = request.CustomerName?.Trim();
            if (plate.Length is < 4 or > 20) return Results.BadRequest(new { message = "Plaka geçersiz." });
            if (email is not null && !AuthEndpoints.IsValidEmail(email)) return Results.BadRequest(new { message = "E-posta adresi geçersiz." });
            if (request.Mileage is < 0) return Results.BadRequest(new { message = "Kilometre sıfırdan küçük olamaz." });
            if ((customerName?.Length ?? 0) > 160 || (phone?.Length ?? 0) > 32 || (request.Complaint?.Length ?? 0) > 2000 || (request.InternalNotes?.Length ?? 0) > 2000)
                return Results.BadRequest(new { message = "Müşteri adı, telefon veya not alanlarından biri çok uzun." });
            if (request.ModelYear is int year && (year < 1950 || year > DateTime.UtcNow.Year + 1))
                return Results.BadRequest(new { message = "Model yılı geçersiz." });

            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var singleUserPlan = SubscriptionPlans.MaxUsersFor(subscription?.PlanCode) == 1
                || await db.Memberships.CountAsync(x => x.IsActive) == 1;

            var activePlate = await db.VehiclePlateHistories.AsNoTracking().SingleOrDefaultAsync(x => x.Plate == plate && x.ValidTo == null);
            Vehicle? vehicle = activePlate is null ? null : await db.Vehicles.SingleAsync(x => x.Id == activePlate.VehicleId);
            var vehicleWasExisting = vehicle is not null;

            // One vehicle can have several customers over time (family, friend, company driver).
            // The customer typed for this visit wins over the last customer linked to the plate;
            // plate-only intake still reuses the latest link instead of creating placeholders.
            var phoneDigits = new string((phone ?? "").Where(char.IsDigit).ToArray());
            var linkedCustomers = vehicle is null
                ? new List<Customer>()
                : await db.CustomerVehicles
                    .Where(x => x.VehicleId == vehicle.Id)
                    .Join(db.Customers, link => link.CustomerId, candidate => candidate.Id, (link, candidate) => candidate)
                    .OrderByDescending(x => x.CreatedAt)
                    .ToListAsync();
            Customer? customer = null;
            if (email is not null)
                customer = await db.Customers.SingleOrDefaultAsync(x => x.Email == email);
            if (customer is null && (!string.IsNullOrWhiteSpace(customerName) || phoneDigits.Length >= 7))
            {
                customer = linkedCustomers.FirstOrDefault(candidate =>
                    (phoneDigits.Length >= 7 && new string((candidate.Phone ?? "").Where(char.IsDigit).ToArray()) == phoneDigits) ||
                    (!string.IsNullOrWhiteSpace(customerName) && string.Equals(
                        $"{candidate.FirstName} {candidate.LastName}".Trim(),
                        customerName,
                        StringComparison.OrdinalIgnoreCase)));
            }
            if (customer is null && string.IsNullOrWhiteSpace(customerName) && phoneDigits.Length < 7)
                customer = linkedCustomers.FirstOrDefault();
            var newCustomer = customer is null;
            if (customer is null)
            {
                var parts = string.IsNullOrWhiteSpace(customerName)
                    ? []
                    : customerName.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                customer = new Customer
                {
                    FirstName = parts.Length > 0 ? parts[0] : "Araç",
                    LastName = parts.Length > 1 ? string.Join(' ', parts.Skip(1)) : "Sahibi",
                    Phone = phone,
                    Email = email,
                    Notes = "Plaka ile hızlı kabul sırasında oluşturuldu."
                };
                db.Customers.Add(customer);
            }
            else
            {
                customer.Email ??= email;
                customer.Phone ??= phone;
            }

            if (vehicle is null)
            {
                vehicle = new Vehicle
                {
                    Plate = plate,
                    Vin = NullIfEmpty(request.Vin)?.ToUpperInvariant(),
                    Make = NullIfEmpty(request.Make),
                    Model = NullIfEmpty(request.Model),
                    ModelYear = request.ModelYear
                };
                db.Vehicles.Add(vehicle);
                db.VehiclePlateHistories.Add(new VehiclePlateHistory { VehicleId = vehicle.Id, Plate = plate, ChangedByUserId = scope.UserId });
            }
            else
            {
                vehicle.Vin ??= NullIfEmpty(request.Vin)?.ToUpperInvariant();
                vehicle.Make ??= NullIfEmpty(request.Make);
                vehicle.Model ??= NullIfEmpty(request.Model);
                vehicle.ModelYear ??= request.ModelYear;
            }
            if (!await db.CustomerVehicles.AnyAsync(x => x.CustomerId == customer.Id && x.VehicleId == vehicle.Id))
                db.CustomerVehicles.Add(new CustomerVehicle { CustomerId = customer.Id, VehicleId = vehicle.Id });
            if (vehicleWasExisting && newCustomer)
                db.AuditEvents.Add(new AuditEvent
                {
                    TenantId = scope.TenantId,
                    UserId = scope.UserId,
                    EntityType = "Vehicle",
                    EntityId = vehicle.Id,
                    FieldName = "CustomerLink",
                    AfterValue = customer.Name,
                    Reason = "Aynı plaka bu ziyarette farklı bir müşteri adına kabul edildi; önceki müşteri kaydı korundu."
                });

            var previousMileage = await db.VehicleMileageReadings.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.VehicleId == vehicle.Id).OrderByDescending(x => x.CreatedAt).Select(x => (int?)x.Mileage).FirstOrDefaultAsync();
            previousMileage ??= await db.WorkOrders.IgnoreQueryFilters().AsNoTracking().Where(x => x.VehicleId == vehicle.Id && x.Mileage != null)
                .OrderByDescending(x => x.OpenedAt).Select(x => x.Mileage).FirstOrDefaultAsync();
            if (request.Mileage is int requestedMileage && previousMileage is int previous && requestedMileage < previous)
                return Results.Conflict(new
                {
                    code = "odometer_decrease",
                    message = $"Girilen kilometre önceki kayıttan düşük. Son kayıt: {previous:N0} km. Gerekçeli düzeltme için ayrıntılı kabul formunu kullanın.",
                    previousMileage,
                    requestedMileage
                });

            var order = new WorkOrder
            {
                Number = await WorkOrderNumbering.NextAsync(db, scope.TenantId),
                CustomerId = customer.Id,
                VehicleId = vehicle.Id,
                AssignedUserId = singleUserPlan ? scope.UserId : null,
                Mileage = request.Mileage,
                CustomerComplaint = string.IsNullOrWhiteSpace(request.Complaint) ? "Plaka ile hızlı kabul" : request.Complaint.Trim(),
                InternalNotes = NullIfEmpty(request.InternalNotes)
            };
            db.WorkOrders.Add(order);
            if (order.Mileage is int mileage)
                db.VehicleMileageReadings.Add(new VehicleMileageReading { VehicleId = vehicle.Id, WorkOrderId = order.Id, Mileage = mileage });
            db.WorkOrderStatusChanges.Add(new WorkOrderStatusChange { WorkOrderId = order.Id, ToStatus = WorkOrderStatus.Received, Note = "Plaka ile hızlı kabul." });
            db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "WorkOrder", EntityId = order.Id, FieldName = "Status", BeforeValue = null, AfterValue = WorkOrderStatus.Received.ToString(), Reason = "Plaka ile hızlı kabul oluşturuldu." });

            string? claimToken = null;
            DateTimeOffset? claimExpiresAt = null;
            if (request.CreateClaimLink != false && scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Portal))
            {
                claimToken = NewPortalToken();
                claimExpiresAt = DateTimeOffset.UtcNow.AddDays(7);
                db.PortalInvites.Add(new PortalInvite
                {
                    CustomerId = customer.Id,
                    VehicleId = vehicle.Id,
                    Email = customer.Email ?? "",
                    TokenHash = AuthEndpoints.HashToken(claimToken),
                    ExpiresAt = claimExpiresAt.Value
                });
            }
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/work-orders/{order.Id}", new
            {
                id = order.Id,
                order.Number,
                status = order.Status.ToString(),
                customerId = customer.Id,
                vehicleId = vehicle.Id,
                plate = vehicle.Plate,
                customerEmail = customer.Email,
                claimToken,
                claimExpiresAt,
                claimEmailRequired = !string.IsNullOrWhiteSpace(customer.Email),
                message = claimToken is null
                    ? "İş emri açıldı."
                    : "İş emri açıldı. Araç sahibi bağlantısını güvenli bir kanaldan iletin."
            });
        });

        shop.MapPost("/work-orders/{id:guid}/claim-link", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            var customer = await db.Customers.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.TenantId == order.TenantId && x.Id == order.CustomerId);
            var token = NewPortalToken();
            var expiresAt = DateTimeOffset.UtcNow.AddDays(7);
            db.PortalInvites.Add(new PortalInvite
            {
                CustomerId = order.CustomerId,
                VehicleId = order.VehicleId,
                Email = customer.Email ?? "",
                TokenHash = AuthEndpoints.HashToken(token),
                ExpiresAt = expiresAt
            });
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId,
                UserId = scope.UserId,
                EntityType = "WorkOrder",
                EntityId = order.Id,
                FieldName = "OwnerClaimLink",
                AfterValue = customer.Email,
                Reason = "Araç sahibi bağlantısı oluşturuldu."
            });
            await db.SaveChangesAsync();
            return Results.Ok(new
            {
                token,
                expiresAt,
                customerEmail = customer.Email,
                claimEmailRequired = !string.IsNullOrWhiteSpace(customer.Email),
                message = "Bağlantı 7 gün geçerli ve tek kullanımlıdır. Araç sahibi bağlantıdan hesap açarak aracı sahiplenir."
            });
        });

        shop.MapGet("/work-orders", async (string? status, string? q, int? skip, int? take, AppDbContext db) =>
        {
            var joined = from w in db.WorkOrders.AsNoTracking()
                         join c in db.Customers.AsNoTracking() on w.CustomerId equals c.Id
                         join v in db.Vehicles.AsNoTracking() on w.VehicleId equals v.Id
                         select new { w, c, v };
            if (Enum.TryParse<WorkOrderStatus>(status, true, out var parsed)) joined = joined.Where(x => x.w.Status == parsed);
            if (!string.IsNullOrWhiteSpace(q))
            {
                var search = q.Trim().ToLower();
                var plateSearch = search.Replace(" ", "");
                joined = joined.Where(x =>
                    x.w.Number.ToLower().Contains(search)
                    || (x.w.CustomerComplaint != null && x.w.CustomerComplaint.ToLower().Contains(search))
                    || x.c.FirstName.ToLower().Contains(search)
                    || x.c.LastName.ToLower().Contains(search)
                    || (x.c.CompanyName != null && x.c.CompanyName.ToLower().Contains(search))
                    || (x.c.Phone != null && x.c.Phone.Contains(search))
                    || x.v.Plate.ToLower().Replace(" ", "").Contains(plateSearch)
                    || (x.v.Make != null && x.v.Make.ToLower().Contains(search))
                    || (x.v.Model != null && x.v.Model.ToLower().Contains(search)));
            }
            var pageSize = Math.Clamp(take ?? 100, 1, 500);
            var rows = await (from x in joined orderby x.w.OpenedAt descending
                              select new WorkOrderListDto(x.w.Id, x.w.Number, x.c.CompanyName ?? (x.c.LastName == "" ? x.c.FirstName : x.c.FirstName + " " + x.c.LastName), x.v.Plate, x.v.Make, x.v.Model, x.w.Status.ToString(), x.w.Mileage, x.w.OpenedAt, x.w.Lines.Sum(l => l.Quantity * l.UnitPrice), x.w.AssignedUserId, new List<StockShortageDto>()))
                .Skip(Math.Max(0, skip ?? 0)).Take(pageSize).ToListAsync();
            var orderIds = rows.Where(x => x.Status == WorkOrderStatus.Approved.ToString()).Select(x => x.Id).ToList();
            var shortageRows = await (from line in db.WorkOrderLines.AsNoTracking()
                                      join order in db.WorkOrders.AsNoTracking() on line.WorkOrderId equals order.Id
                                      join part in db.InventoryParts.AsNoTracking() on line.PartId equals (Guid?)part.Id
                                      join stock in db.BranchStocks.AsNoTracking() on new { order.BranchId, PartId = part.Id } equals new { stock.BranchId, stock.PartId } into stocks
                                      from stock in stocks.DefaultIfEmpty()
                                      where orderIds.Contains(line.WorkOrderId) && line.Type == WorkLineType.Part && !line.StockDeducted
                                            && line.Quantity > (stock == null ? 0m : stock.QuantityOnHand)
                                      select new StockShortageDto(line.PartId, part.Name, line.Quantity, stock == null ? 0m : stock.QuantityOnHand, line.Quantity - (stock == null ? 0m : stock.QuantityOnHand), line.WorkOrderId)).ToListAsync();
            return Results.Ok(rows.Select(row => row with { StockShortages = shortageRows.Where(x => x.WorkOrderId == row.Id).Select(x => x with { WorkOrderId = null }).ToList() }));
        });

        shop.MapGet("/work-orders/{id:guid}", async (Guid id, AppDbContext db) =>
        {
            var order = await db.WorkOrders.AsNoTracking().Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            var customer = await db.Customers.AsNoTracking().SingleAsync(x => x.Id == order.CustomerId);
            var vehicle = await db.Vehicles.AsNoTracking().SingleAsync(x => x.Id == order.VehicleId);
            string? assignedUserName = null;
            if (order.AssignedUserId is Guid assigned)
            {
                var assignee = await db.Users.AsNoTracking().Where(x => x.Id == assigned).Select(x => new { x.FirstName, x.LastName }).SingleOrDefaultAsync();
                if (assignee is not null) assignedUserName = $"{assignee.FirstName} {assignee.LastName}".Trim();
            }
            var historyRows = await db.WorkOrderStatusChanges.AsNoTracking().Where(x => x.WorkOrderId == id).OrderBy(x => x.CreatedAt).ToListAsync();
            var diagnoses = await db.WorkOrderDiagnoses.AsNoTracking().Where(x => x.WorkOrderId == id).OrderBy(x => x.CreatedAt).ToListAsync();
            var activities = await db.WorkOrderActivities.AsNoTracking().Where(x => x.WorkOrderId == id).OrderBy(x => x.CreatedAt).ToListAsync();
            var qualityChecks = await db.WorkOrderQualityCheckItems.AsNoTracking().Where(x => x.WorkOrderId == id).OrderBy(x => x.Code).ToListAsync();
            var changeAuditRows = await db.AuditEvents.AsNoTracking()
                .Where(x => x.TenantId == order.TenantId && x.EntityType == "WorkOrder" && x.EntityId == id
                    && (x.FieldName == "LineAdded" || x.FieldName == "LineUpdated" || x.FieldName == "LineDeleted"
                        || x.FieldName == "Mileage" || x.FieldName == "CustomerComplaint" || x.FieldName == "DamageNotes"
                        || x.FieldName == "InternalNotes" || x.FieldName == "AssignedUser"))
                .OrderByDescending(x => x.ChangedAt)
                .Take(100)
                .ToListAsync();
            var actorIds = historyRows.Select(x => x.CreatedByUserId).Concat(diagnoses.Select(x => x.CreatedByUserId)).Concat(activities.Select(x => x.CreatedByUserId)).Concat(changeAuditRows.Select(x => x.UserId)).Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToList();
            var actorNameRows = await db.Users.AsNoTracking().Where(x => actorIds.Contains(x.Id)).Select(x => new { x.Id, x.FirstName, x.LastName }).ToListAsync();
            var actorNames = actorNameRows.ToDictionary(x => x.Id, x => $"{x.FirstName} {x.LastName}".Trim());
            var actorTitles = await db.Memberships.AsNoTracking().Where(x => actorIds.Contains(x.UserId) && x.IsActive).ToDictionaryAsync(x => x.UserId, x => x.JobTitle);
            var history = historyRows.Select(x => new StatusHistoryDto(x.FromStatus?.ToString(), x.ToStatus.ToString(), x.Note, x.CreatedAt, x.CreatedByUserId is Guid userId && actorNames.TryGetValue(userId, out var name) ? name : null, x.CreatedByUserId is Guid titleUser && actorTitles.TryGetValue(titleUser, out var title) ? title : null)).ToList();
            var diagnosisDtos = diagnoses.Select(x => new WorkOrderDiagnosisDto(x.Id, x.VehicleArea, x.IssueType, x.Outcome, x.Note, x.ShareWithOwner, x.CreatedAt, x.CreatedByUserId is Guid userId && actorNames.TryGetValue(userId, out var name) ? name : null, x.CreatedByUserId is Guid titleUser && actorTitles.TryGetValue(titleUser, out var title) ? title : null)).ToList();
            var activityPartIds = activities.Where(x => x.PartId.HasValue).Select(x => x.PartId!.Value).Distinct().ToList();
            var activityPartNames = activityPartIds.Count == 0 ? new Dictionary<Guid, string>() : await db.InventoryParts.AsNoTracking().Where(x => activityPartIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var activityDtos = activities.Select(x => new WorkOrderActivityDto(x.Id, x.Type, x.Summary, x.Note, x.ShareWithOwner, x.DueAtMileage, x.DueAt, x.CreatedAt, x.CreatedByUserId is Guid userId && actorNames.TryGetValue(userId, out var name) ? name : null, x.CreatedByUserId is Guid titleUser && actorTitles.TryGetValue(titleUser, out var title) ? title : null, x.PartId, x.PartId is Guid partId && activityPartNames.TryGetValue(partId, out var partName) ? partName : null, x.Quantity)).ToList();
            var changeHistory = changeAuditRows.Select(x => new WorkOrderChangeHistoryDto(
                x.FieldName, x.BeforeValue, x.AfterValue, x.Reason, x.ChangedAt,
                x.UserId is Guid changeUserId && actorNames.TryGetValue(changeUserId, out var changeUserName) ? changeUserName : null,
                x.UserId is Guid changeTitleUser && actorTitles.TryGetValue(changeTitleUser, out var changeTitle) ? changeTitle : null)).ToList();
            var stockShortages = await GetStockShortages(db, order);
            var checks = await MapQualityChecks(db, qualityChecks);
            var historyPublished = await db.SharedServiceRecords.AsNoTracking().AnyAsync(x => x.WorkOrderId == id);
            var deliveryIncomeRecorded = await db.CashEntries.AsNoTracking().AnyAsync(x => x.WorkOrderId == id && x.SourceKey != null);
            var orderTotal = order.Lines.Sum(l => l.Quantity * l.UnitPrice);
            var collectedAmount = await db.CashEntries.AsNoTracking().Where(x => x.WorkOrderId == id && x.Type == "Income").SumAsync(x => (decimal?)x.Amount) ?? 0;
            var remainingAmount = Math.Max(0, orderTotal - collectedAmount);
            var vehicleWarranty = (await Warranty.ForVehiclesAsync(db, [order.VehicleId], DateTimeOffset.UtcNow)).GetValueOrDefault(order.VehicleId);
            var orderWarranty = order.WarrantyMonths is null && order.WarrantyKmLimit is null && order.WarrantyEndsAt is null
                ? null
                : new OrderWarrantyDto(order.WarrantyMonths, order.WarrantyKmLimit, order.WarrantyEndsAt);
            return Results.Ok(new WorkOrderDetailDto(order.Id, order.Number, order.Status.ToString(), new CustomerDto(customer.Id, customer.FirstName, customer.LastName, customer.CompanyName, customer.Name, customer.Phone, customer.Email, customer.Notes, customer.AnonymizedAt), new VehicleDto(vehicle.Id, vehicle.Plate, vehicle.Vin, vehicle.Make, vehicle.Model, vehicle.ModelYear), order.Mileage, order.CustomerComplaint, order.DamageNotes, order.InternalNotes, order.OpenedAt, order.CompletedAt, order.DeliveredAt, order.AssignedUserId, assignedUserName, order.Lines.Select(l => new WorkOrderLineDto(l.Id, l.Type.ToString(), l.Description, l.Quantity, l.UnitPrice, l.PartId, l.StockDeducted)).ToList(), history, diagnosisDtos, activityDtos, checks, stockShortages, historyPublished, deliveryIncomeRecorded, changeHistory, collectedAmount, remainingAmount, orderWarranty, vehicleWarranty));
        });

        shop.MapGet("/work-orders/{id:guid}/quality-check", async (Guid id, AppDbContext db) =>
        {
            if (!await db.WorkOrders.AnyAsync(x => x.Id == id)) return Results.NotFound();
            var rows = await db.WorkOrderQualityCheckItems.AsNoTracking().Where(x => x.WorkOrderId == id).OrderBy(x => x.Code).ToListAsync();
            return Results.Ok(await MapQualityChecks(db, rows));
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
                row.ShareWithOwner = item.ShareWithOwner;
                row.CheckedByUserId = scope.UserId;
                row.CheckedAt = now;
            }
            await db.SaveChangesAsync();
            return Results.Ok(await MapQualityChecks(db, rows));
        });

        shop.MapPost("/work-orders/{id:guid}/diagnoses", async (Guid id, WorkOrderDiagnosisRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status != WorkOrderStatus.Diagnosis) return Results.Conflict(new { message = "Arıza tespiti yalnızca iş emri arıza tespiti aşamasındayken kaydedilebilir." });
            var role = await db.Memberships.Where(x => x.UserId == scope.UserId && x.IsActive).Select(x => x.Role).SingleOrDefaultAsync();
            if (role is not ("Owner" or "Manager" or "Technician")) return Results.Forbid();
            var outcome = request.Outcome?.Trim();
            if (string.IsNullOrWhiteSpace(request.VehicleArea) || string.IsNullOrWhiteSpace(request.IssueType) || outcome is not ("Found" or "NotFound" or "NoFault") ||
                (outcome == "NotFound" && string.IsNullOrWhiteSpace(request.Note)))
                return Results.BadRequest(new { message = "Araç bölümü, arıza türü ve sonuç seçilmeli. “Arıza bulunamadı” seçeneğinde nedeni açıklanmalıdır." });
            var diagnosis = new WorkOrderDiagnosis { WorkOrderId = id, VehicleArea = request.VehicleArea.Trim(), IssueType = request.IssueType.Trim(), Outcome = outcome!, Note = NullIfEmpty(request.Note), ShareWithOwner = request.ShareWithOwner };
            db.WorkOrderDiagnoses.Add(diagnosis);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/work-orders/{id}/diagnoses/{diagnosis.Id}", new { diagnosis.Id, diagnosis.VehicleArea, diagnosis.IssueType, diagnosis.Outcome, diagnosis.Note, diagnosis.ShareWithOwner, diagnosis.CreatedAt, diagnosis.CreatedByUserId });
        });

        shop.MapPost("/work-orders/{id:guid}/activities", async (Guid id, WorkOrderActivityRequest request, AppDbContext db, TenantScope scope) =>
        {
            var order = await db.WorkOrders.SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (order.Status is not (WorkOrderStatus.InProgress or WorkOrderStatus.QualityCheck)) return Results.Conflict(new { message = "Servis günlüğü yalnızca işlem veya kalite kontrol aşamasında düzenlenebilir." });
            var allowedTypes = new[] { "WorkPerformed", "PartReplaced", "Finding", "Note", "FollowUp" };
            var type = request.Type?.Trim() ?? "";
            if (!allowedTypes.Contains(type) || string.IsNullOrWhiteSpace(request.Summary)) return Results.BadRequest(new { message = "Geçerli işlem türü ve açıklama gerekli." });
            if (type == "FollowUp" && request.DueAt is null && request.DueAtMileage is null) return Results.BadRequest(new { message = "Sonraki bakım için tarih veya kilometre girin." });
            if (request.DueAtMileage < 0) return Results.BadRequest(new { message = "Sonraki bakım kilometresi sıfırdan küçük olamaz." });
            if (type != "PartReplaced" && request.PartId.HasValue) return Results.BadRequest(new { message = "Stok parçası yalnızca “Değişen parça” işlem türünde seçilebilir." });
            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var inventoryEnabled = scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory);
            var quantity = type == "PartReplaced" ? request.Quantity ?? 1 : 1;
            if (type == "PartReplaced")
            {
                if (quantity <= 0) return Results.BadRequest(new { message = "Değişen parça miktarı sıfırdan büyük olmalı." });
                if (request.PartId is null && inventoryEnabled) return Results.BadRequest(new { message = "Değişen parça için stoktan bir parça seçin." });
                if (request.PartId is null && !inventoryEnabled && string.IsNullOrWhiteSpace(request.Summary)) return Results.BadRequest(new { message = "Değişen parça adını girin." });
            }

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            string? partName = null;
            InventoryPart? part = null;
            if (type == "PartReplaced" && inventoryEnabled && request.PartId is Guid partId)
            {
                part = await db.InventoryParts.SingleOrDefaultAsync(x => x.Id == partId);
                if (part is null) return Results.BadRequest(new { message = "Seçilen stok parçası bu işletmede bulunamadı." });
                var activityAvailable = await BranchStockLedger.AvailableAsync(db, order.BranchId, part.Id);
                if (activityAvailable < quantity)
                    return Results.Conflict(new { code = "insufficient_stock", message = $"{part.Name} için bu şubede yeterli stok yok. Mevcut: {activityAvailable:0.###}, gerekli: {quantity:0.###}.", stockShortages = new[] { new StockShortageDto(part.Id, part.Name, quantity, activityAvailable, Math.Max(0, quantity - activityAvailable), order.Id) } });
                partName = part.Name;
            }

            var activity = new WorkOrderActivity
            {
                WorkOrderId = id, Type = type, Summary = request.Summary.Trim(), Note = NullIfEmpty(request.Note),
                ShareWithOwner = request.ShareWithOwner, DueAt = type == "FollowUp" ? request.DueAt : null,
                DueAtMileage = type == "FollowUp" ? request.DueAtMileage : null, PartId = part?.Id, Quantity = quantity
            };
            db.WorkOrderActivities.Add(activity);
            if (part is not null)
            {
                await BranchStockLedger.ApplyAsync(db, order.BranchId, part, -quantity);
                db.StockMovements.Add(new StockMovement { PartId = part.Id, WorkOrderId = order.Id, QuantityDelta = -quantity, Reason = $"İş emri {order.Number} değişen parça", IdempotencyKey = $"activity:{activity.Id}" });
            }
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/v1/work-orders/{id}/activities/{activity.Id}", new { activity.Id, activity.Type, activity.Summary, activity.Note, activity.ShareWithOwner, activity.DueAtMileage, activity.DueAt, activity.CreatedAt, activity.CreatedByUserId, activity.PartId, partName, activity.Quantity });
        });

        shop.MapPost("/work-orders/{id:guid}/status", async (Guid id, StatusChangeRequest request, AppDbContext db, TenantScope scope, RealtimeStream stream) =>
        {
            if (!Enum.TryParse<WorkOrderStatus>(request.Status, true, out var target)) return Results.BadRequest(new { message = "İş emri durumu geçersiz." });
            if (request.PaymentMethod is not null && !PaymentMethods.IsValid(request.PaymentMethod)) return Results.BadRequest(new { message = "Geçerli bir ödeme yöntemi seçin." });
            if (request.WarrantyMonths is < 0 or > 120 || request.WarrantyKmLimit is < 0 or > 1_000_000) return Results.BadRequest(new { message = "Garanti süresi 0–120 ay, kilometre limiti 0–1.000.000 arasında olmalı." });
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var order = await db.WorkOrders.Include(x => x.Lines).SingleOrDefaultAsync(x => x.Id == id);
            if (order is null) return Results.NotFound();
            if (!Allowed(order.Status, target)) return Results.Conflict(new { message = $"{order.Status} durumundan {target} durumuna geçiş yapılamaz." });
            var previous = order.Status;
            if (previous == WorkOrderStatus.Diagnosis && target == WorkOrderStatus.AwaitingApproval &&
                !await db.WorkOrderDiagnoses.AnyAsync(x => x.WorkOrderId == id))
                return Results.Conflict(new { code = "diagnosis_required", message = "Onaya göndermeden önce araç bölümü, arıza türü ve sonuç kaydedilmelidir." });
            if (previous == WorkOrderStatus.AwaitingApproval && target == WorkOrderStatus.Approved)
            {
                var role = await db.Memberships.Where(x => x.UserId == scope.UserId && x.IsActive).Select(x => x.Role).SingleOrDefaultAsync();
                if (role is not ("Owner" or "Manager"))
                    return Results.Json(new { code = "approval_forbidden", message = "Müşteri onayı portal üzerinden alınmalı. Portal hesabı olmayan müşteriler için onayı yalnızca işletme sahibi veya yönetici kaydedebilir." }, statusCode: StatusCodes.Status403Forbidden);
                if (string.IsNullOrWhiteSpace(request.Note))
                    return Results.Conflict(new { code = "approval_note_required", message = "Müşteri onayını kaydetmek için onayın nasıl alındığını (telefon, imza vb.) not edin." });
            }
            if (target == WorkOrderStatus.Completed)
            {
                var checks = await db.WorkOrderQualityCheckItems.Where(x => x.WorkOrderId == id).ToListAsync();
                if (checks.Count != QualityCheckItems.Length || checks.Any(x => x.Result == "Pending" || (x.Result == "Attention" && string.IsNullOrWhiteSpace(x.Note))))
                    return Results.Conflict(new { message = "Araç tamamlanmadan önce kalite kontrol listesindeki tüm maddeler kaydedilmelidir." });
            }
            if (target == WorkOrderStatus.InProgress)
            {
                var pendingParts = order.Lines.Where(x => x.Type == WorkLineType.Part && x.PartId != null && !x.StockDeducted).ToList();
                var neededIds = pendingParts.Select(x => x.PartId!.Value).Distinct().ToList();
                var partLookup = await db.InventoryParts.Where(x => neededIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
                var branchAvailable = new Dictionary<Guid, decimal>();
                foreach (var partId in neededIds)
                    branchAvailable[partId] = await BranchStockLedger.AvailableAsync(db, order.BranchId, partId);
                // Compare the aggregated need per part, otherwise several lines of the same
                // part could each pass while the branch does not have enough in total.
                var shortages = pendingParts
                    .GroupBy(line => line.PartId!.Value)
                    .Where(group => !partLookup.ContainsKey(group.Key) || branchAvailable.GetValueOrDefault(group.Key) < group.Sum(line => line.Quantity))
                    .Select(group =>
                    {
                        var required = group.Sum(line => line.Quantity);
                        var available = branchAvailable.GetValueOrDefault(group.Key);
                        return partLookup.TryGetValue(group.Key, out var part)
                            ? new StockShortageDto(part.Id, part.Name, required, available, Math.Max(0, required - available), order.Id)
                            : new StockShortageDto(group.Key, group.First().Description, required, 0, required, order.Id);
                    }).ToList();
                if (shortages.Count > 0)
                    return Results.Conflict(new { code = "insufficient_stock", message = "İşlem başlatılamadı. Gerekli parçalar bu şubede tamamlanınca tekrar deneyin.", stockShortages = shortages });
                foreach (var line in pendingParts)
                {
                    var part = partLookup[line.PartId!.Value];
                    await BranchStockLedger.ApplyAsync(db, order.BranchId, part, -line.Quantity);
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
            var incomeCreated = false;
            decimal incomeAmount = 0;
            if (target == WorkOrderStatus.Delivered)
            {
                order.DeliveredAt = DateTimeOffset.UtcNow;
                order.WarrantyMonths = request.WarrantyMonths is int warrantyMonths && warrantyMonths > 0 ? warrantyMonths : null;
                order.WarrantyKmLimit = request.WarrantyKmLimit is int warrantyKm && warrantyKm > 0 ? warrantyKm : null;
                order.WarrantyStartMileage = order.WarrantyKmLimit is not null
                    ? order.Mileage ?? await db.VehicleMileageReadings.Where(x => x.VehicleId == order.VehicleId).MaxAsync(x => (int?)x.Mileage)
                    : null;
                order.WarrantyEndsAt = order.WarrantyMonths is int months ? order.DeliveredAt.Value.AddMonths(months) : null;
                var orderTotal = order.Lines.Sum(x => x.Quantity * x.UnitPrice);
                var sourceKey = $"work-order-delivery:{order.Id}";
                // Partial collections recorded earlier reduce the amount posted at delivery so
                // the same money is never counted twice.
                var alreadyCollected = await db.CashEntries.Where(x => x.WorkOrderId == order.Id && x.Type == "Income" && (x.SourceKey == null || x.SourceKey != sourceKey))
                    .SumAsync(x => (decimal?)x.Amount) ?? 0;
                incomeAmount = Math.Max(0, orderTotal - alreadyCollected);
                if (incomeAmount > 0 && !await db.CashEntries.AnyAsync(x => x.SourceKey == sourceKey))
                {
                    var customer = await db.Customers.AsNoTracking().SingleAsync(x => x.Id == order.CustomerId);
                    var vehicle = await db.Vehicles.AsNoTracking().SingleAsync(x => x.Id == order.VehicleId);
                    db.CashEntries.Add(new CashEntry
                    {
                        Type = "Income",
                        Category = "Servis geliri",
                        Description = BuildDeliveryIncomeDescription(order, customer, vehicle),
                        Amount = incomeAmount,
                        EntryDate = LocalDate(DateTimeOffset.UtcNow),
                        WorkOrderId = order.Id,
                        BranchId = order.BranchId,
                        SourceKey = sourceKey,
                        PaymentMethod = request.PaymentMethod
                    });
                    incomeCreated = true;
                }
                if (!await db.SharedServiceRecords.AnyAsync(x => x.WorkOrderId == order.Id))
                {
                    var summary = order.Lines.Count > 0
                        ? string.Join(" · ", order.Lines.Select(x => x.Description))
                        : order.CustomerComplaint ?? "Servis tamamlandı.";
                    db.SharedServiceRecords.Add(new SharedServiceRecord
                    {
                        VehicleId = order.VehicleId,
                        WorkOrderId = order.Id,
                        Summary = summary.Length > 500 ? summary[..500] : summary,
                        Mileage = order.Mileage,
                        ServicedAt = order.CompletedAt ?? DateTimeOffset.UtcNow,
                        DocumentsShared = await db.WorkOrderDocuments.AnyAsync(x => x.WorkOrderId == order.Id && x.SharedWithOwner)
                    });
                }
            }
            db.WorkOrderStatusChanges.Add(new WorkOrderStatusChange { WorkOrderId = order.Id, FromStatus = previous, ToStatus = target, Note = request.Note?.Trim() });
            db.AuditEvents.Add(new AuditEvent { TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "WorkOrder", EntityId = order.Id, FieldName = "Status", BeforeValue = previous.ToString(), AfterValue = target.ToString(), Reason = request.Note?.Trim() ?? "Durum güncellendi." });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            stream.Publish(new RealtimeEvent("work-order", order.TenantId, order.VehicleId));
            return Results.Ok(new { order.Id, status = order.Status.ToString(), order.CompletedAt, order.DeliveredAt, incomeCreated, incomeAmount });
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
            if (category is not ("VehiclePhoto" or "Estimate" or "Report" or "Other" or "AfterServicePhoto" or "AfterServiceReport" or "AfterServiceOther")) category = "Other";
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
            if (customer.AnonymizedAt is not null) return Results.Conflict(new { message = "Anonimleştirilmiş müşteriye portal daveti oluşturulamaz." });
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
        (WorkOrderStatus.Diagnosis, WorkOrderStatus.AwaitingApproval or WorkOrderStatus.Cancelled) => true,
        (WorkOrderStatus.AwaitingApproval, WorkOrderStatus.Approved or WorkOrderStatus.Cancelled) => true,
        (WorkOrderStatus.Approved, WorkOrderStatus.InProgress or WorkOrderStatus.Cancelled) => true,
        (WorkOrderStatus.InProgress, WorkOrderStatus.QualityCheck) => true,
        (WorkOrderStatus.QualityCheck, WorkOrderStatus.InProgress or WorkOrderStatus.Completed) => true,
        (WorkOrderStatus.Completed, WorkOrderStatus.Delivered) => true,
        _ => false
    };

    private static async Task<List<StockShortageDto>> GetStockShortages(AppDbContext db, WorkOrder order)
    {
        var pending = order.Lines.Where(x => x.Type == WorkLineType.Part && x.PartId is not null && !x.StockDeducted).ToList();
        var ids = pending.Select(x => x.PartId!.Value).Distinct().ToList();
        var parts = ids.Count == 0 ? new Dictionary<Guid, InventoryPart>() : await db.InventoryParts.AsNoTracking().Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
        var branchStocks = ids.Count == 0 ? new Dictionary<Guid, decimal>() : await db.BranchStocks.AsNoTracking()
            .Where(x => x.BranchId == order.BranchId && ids.Contains(x.PartId))
            .ToDictionaryAsync(x => x.PartId, x => x.QuantityOnHand);
        return pending.Where(x => !parts.TryGetValue(x.PartId!.Value, out var part) || x.Quantity > branchStocks.GetValueOrDefault(x.PartId!.Value)).Select(x =>
        {
            var available = branchStocks.GetValueOrDefault(x.PartId!.Value);
            if (!parts.TryGetValue(x.PartId!.Value, out var part)) return new StockShortageDto(x.PartId, x.Description, x.Quantity, 0, x.Quantity, order.Id);
            return new StockShortageDto(x.PartId, part.Name, x.Quantity, available, Math.Max(0, x.Quantity - available), order.Id);
        }).ToList();
    }

    private static async Task<List<QualityCheckItemDto>> MapQualityChecks(AppDbContext db, List<WorkOrderQualityCheckItem> rows)
    {
        var ids = rows.Where(x => x.CheckedByUserId.HasValue).Select(x => x.CheckedByUserId!.Value).Distinct().ToList();
        var nameRows = await db.Users.AsNoTracking().Where(x => ids.Contains(x.Id)).Select(x => new { x.Id, x.FirstName, x.LastName }).ToListAsync();
        var names = nameRows.ToDictionary(x => x.Id, x => $"{x.FirstName} {x.LastName}".Trim());
        var titles = await db.Memberships.AsNoTracking().Where(x => ids.Contains(x.UserId) && x.IsActive).ToDictionaryAsync(x => x.UserId, x => x.JobTitle);
        return rows.OrderBy(x => x.Code).Select(x => new QualityCheckItemDto(x.Code, x.Label, x.Result, x.Note, x.CheckedByUserId, x.CheckedAt, x.ShareWithOwner,
            x.CheckedByUserId is Guid userId && names.TryGetValue(userId, out var name) ? name : null,
            x.CheckedByUserId is Guid titleId && titles.TryGetValue(titleId, out var title) ? title : null)).ToList();
    }

    internal static string DescribeLine(WorkOrderLine line, InventoryPart? part)
    {
        var type = line.Type == WorkLineType.Part ? "Parça" : "İşçilik";
        var summary = $"{type}: {line.Description} · {line.Quantity.ToString("0.###", TurkishCulture)} × {line.UnitPrice.ToString("N2", TurkishCulture)} TL";
        if (part is not null)
            summary += $" · {part.Name} · {(line.StockDeducted ? "stok düşüldü" : "stok düşülecek")}";
        return summary;
    }

    public static string NormalizePlate(string value) => new(value.Trim().Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
    private static string NewPortalToken() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    private static string CustomerDisplayName(string firstName, string lastName, string? companyName) =>
        string.IsNullOrWhiteSpace(companyName) ? $"{firstName} {lastName}".Trim() : companyName;
    private static string? NullIfEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    private static string NormalizeCustomerKind(string? kind, string? companyName) =>
        string.Equals(kind, "Company", StringComparison.OrdinalIgnoreCase) || (kind is null && companyName is not null) ? "Company" : "Individual";
    private static string? NormalizeTaxNumber(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : new string(value.Where(char.IsDigit).ToArray());

    private static string BuildDeliveryIncomeDescription(WorkOrder order, Customer customer, Vehicle vehicle)
    {
        var culture = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");
        var lines = string.Join(" | ", order.Lines.Select(line =>
            $"{line.Description} ({line.Quantity.ToString("0.###", culture)} × {line.UnitPrice.ToString("N2", culture)} TL)"));
        return $"{order.Number} · {customer.Name} · {vehicle.Plate} · {lines}";
    }

    private static DateOnly LocalDate(DateTimeOffset value) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(value, TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul")).DateTime);
}

public sealed record CustomerRequest(string? FirstName, string? LastName, string? CompanyName, string? Phone, string? Email, string? Notes, string? Plate = null, string? Vin = null, string? Make = null, string? Model = null, int? ModelYear = null, string? Kind = null, string? TaxNumber = null, string? TaxOffice = null, string? ContactName = null, bool? NotifyEmail = null, bool? NotifySms = null);
public sealed record CustomerUpdateRequest(string? FirstName, string? LastName, string? CompanyName, string? Phone, string? Email, string Reason, string? Kind = null, string? TaxNumber = null, string? TaxOffice = null, string? ContactName = null, bool? NotifyEmail = null, bool? NotifySms = null);
public sealed record CustomerDto(Guid Id, string FirstName, string LastName, string? CompanyName, string Name, string? Phone, string? Email, string? Notes, DateTimeOffset? AnonymizedAt = null, string Kind = "Individual", string? TaxNumber = null, string? TaxOffice = null, string? ContactName = null, bool NotifyEmail = true, bool NotifySms = true);
public sealed record VehicleRequest(Guid CustomerId, string Plate, string? Vin, string? Make, string? Model, int? ModelYear);
public sealed record PlateChangeRequest(string Plate, string Reason);
public sealed record VehicleDto(Guid Id, string Plate, string? Vin, string? Make, string? Model, int? ModelYear);
public sealed record VehicleTenantDto(Guid Id, Guid CustomerId, string Plate, string? Vin, string? Make, string? Model, int? ModelYear, VehicleWarrantyDto? Warranty = null);
public sealed record WorkOrderLineRequest(WorkLineType Type, string Description, decimal Quantity, decimal UnitPrice, Guid? PartId);
public sealed record WorkOrderCreateRequest(Guid? CustomerId, Guid? VehicleId, int? Mileage, string? CustomerComplaint, string? DamageNotes, string? InternalNotes, List<WorkOrderLineRequest>? Lines, Guid? AssignedUserId = null, NewCustomerIntakeRequest? NewCustomer = null, NewVehicleIntakeRequest? NewVehicle = null, string? MileageOverrideReason = null);
public sealed record WorkOrderUpdateRequest(int? Mileage, string? CustomerComplaint, string? DamageNotes, string? InternalNotes, Guid? AssignedUserId, string? ChangeReason = null, string? MileageOverrideReason = null);
public sealed record NewCustomerIntakeRequest(string? FirstName, string? LastName, string? CompanyName, string? Phone, string? Email, string? Notes);
public sealed record NewVehicleIntakeRequest(string Plate, string? Vin, string? Make, string? Model, int? ModelYear);
public sealed record WorkOrderListDto(Guid Id, string Number, string Customer, string Plate, string? Make, string? Model, string Status, int? Mileage, DateTimeOffset OpenedAt, decimal Total, Guid? AssignedUserId, List<StockShortageDto> StockShortages);
public sealed record WorkOrderLineDto(Guid Id, string Type, string Description, decimal Quantity, decimal UnitPrice, Guid? PartId, bool StockDeducted);
public sealed record StatusHistoryDto(string? From, string To, string? Note, DateTimeOffset CreatedAt, string? ActorName = null, string? ActorJobTitle = null);
public sealed record StockShortageDto(Guid? PartId, string PartName, decimal RequiredQuantity, decimal AvailableQuantity, decimal MissingQuantity, Guid? WorkOrderId = null);
public sealed record WorkOrderDiagnosisDto(Guid Id, string VehicleArea, string IssueType, string Outcome, string? Note, bool ShareWithOwner, DateTimeOffset CreatedAt, string? ActorName, string? ActorJobTitle);
public sealed record WorkOrderActivityDto(Guid Id, string Type, string Summary, string? Note, bool ShareWithOwner, int? DueAtMileage, DateTimeOffset? DueAt, DateTimeOffset CreatedAt, string? ActorName, string? ActorJobTitle, Guid? PartId = null, string? PartName = null, decimal Quantity = 1);
public sealed record WorkOrderChangeHistoryDto(string Field, string? BeforeValue, string? AfterValue, string Reason, DateTimeOffset ChangedAt, string? ActorName = null, string? ActorJobTitle = null);
public sealed record WorkOrderDetailDto(Guid Id, string Number, string Status, CustomerDto Customer, VehicleDto Vehicle, int? Mileage, string? CustomerComplaint, string? DamageNotes, string? InternalNotes, DateTimeOffset OpenedAt, DateTimeOffset? CompletedAt, DateTimeOffset? DeliveredAt, Guid? AssignedUserId, string? AssignedUserName, List<WorkOrderLineDto> Lines, List<StatusHistoryDto> History, List<WorkOrderDiagnosisDto> Diagnoses, List<WorkOrderActivityDto> Activities, List<QualityCheckItemDto> QualityChecks, List<StockShortageDto> StockShortages, bool HistoryPublished = false, bool DeliveryIncomeRecorded = false, List<WorkOrderChangeHistoryDto>? ChangeHistory = null, decimal CollectedAmount = 0, decimal RemainingAmount = 0, OrderWarrantyDto? Warranty = null, VehicleWarrantyDto? VehicleWarranty = null);
public sealed record StatusChangeRequest(string Status, string? Note, string? PaymentMethod = null, int? WarrantyMonths = null, int? WarrantyKmLimit = null);
public sealed record WorkOrderPaymentRequest(decimal Amount, string PaymentMethod, DateOnly? EntryDate = null, string? Note = null);
public sealed record QualityCheckItemUpdate(string Code, string Result, string? Note, bool ShareWithOwner = false);
public sealed record QualityCheckUpdateRequest(List<QualityCheckItemUpdate> Items);
public sealed record QualityCheckItemDto(string Code, string Label, string Result, string? Note, Guid? CheckedByUserId, DateTimeOffset? CheckedAt, bool ShareWithOwner = false, string? CheckedByName = null, string? CheckedByJobTitle = null);
public sealed record WorkOrderDiagnosisRequest(string VehicleArea, string IssueType, string Outcome, string? Note, bool ShareWithOwner = false);
public sealed record WorkOrderActivityRequest(string Type, string Summary, string? Note, bool ShareWithOwner = false, int? DueAtMileage = null, DateTimeOffset? DueAt = null, Guid? PartId = null, decimal? Quantity = null);
public sealed record PublishHistoryRequest(string Summary, bool DocumentsShared = false);
public sealed record PortalInviteRequest(Guid CustomerId, Guid VehicleId, string Email);
public sealed record QuickIntakeRequest(string? Plate, string? Vin, string? Make, string? Model, int? ModelYear, int? Mileage, string? Complaint, string? CustomerName, string? Phone, string? Email, bool CreateClaimLink = true, string? InternalNotes = null);
public sealed record DocumentDto(Guid Id, string FileName, string ContentType, long SizeBytes, string Category, bool SharedWithOwner, DateTimeOffset CreatedAt);
