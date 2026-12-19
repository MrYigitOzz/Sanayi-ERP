using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features.DataImport;

public sealed record ImportCommitRow(int RowNumber, Dictionary<string, string?> Values);
public sealed record ImportCommitRequest(string Kind, string? FileName, string? IdempotencyKey, List<ImportCommitRow>? Rows);
public sealed record ImportRowResult(int RowNumber, string Status, string? Message);
public sealed record ImportCommitResponse(
    Guid BatchId,
    bool Duplicate,
    string Kind,
    string FileName,
    int TotalRows,
    int CreatedCount,
    int LinkedCount,
    int SkippedCount,
    int FailedCount,
    List<ImportRowResult> Rows);

public sealed class ImportValidationException(IReadOnlyList<ImportRowResult> errors)
    : ImportException("Bazı satırlarda düzeltilmesi gereken hatalar var.")
{
    public IReadOnlyList<ImportRowResult> Errors { get; } = errors;
}

/// <summary>
/// Preview and commit pipeline for customer/vehicle/inventory spreadsheets.
/// Everything is tenant-scoped through <see cref="AppDbContext"/> filters; vehicle
/// plate lookups are global by design because a vehicle may visit several workshops,
/// but the customer link and import batch are always created inside the active tenant.
/// </summary>
public static class ImportService
{
    private static readonly JsonSerializerOptions ResultJson = new(JsonSerializerDefaults.Web);

    public static async Task<ImportPreviewResponse> PreviewAsync(
        AppDbContext db,
        string kind,
        string fileName,
        Stream stream,
        Dictionary<string, string?>? requestedMapping,
        CancellationToken cancellationToken)
    {
        if (!ImportKinds.IsValid(kind)) throw new ImportException("Geçersiz içe aktarma türü.");
        fileName = SafeFileName(fileName);

        var sheet = await SpreadsheetReader.ReadAsync(stream, fileName, cancellationToken);
        var mapping = ImportSchema.NormalizeMapping(kind, sheet.Headers, requestedMapping);
        var columns = sheet.Headers.Select(header => new ImportColumn(header, mapping[header])).ToList();

        var candidates = new List<(int RowNumber, ImportRowValidation Validation)>();
        for (var index = 0; index < sheet.Rows.Count; index++)
        {
            var row = sheet.Rows[index];
            var input = new Dictionary<string, string?>(StringComparer.Ordinal);
            for (var column = 0; column < sheet.Headers.Count; column++)
            {
                if (mapping[sheet.Headers[column]] is not { } field || input.ContainsKey(field)) continue;
                input[field] = column < row.Count ? row[column] : null;
            }
            candidates.Add((index + 2, ImportSchema.Validate(kind, input)));
        }

        var hints = await LoadHintsAsync(db, kind, candidates.Select(x => x.Validation).ToList(), cancellationToken);
        var rows = new List<ImportPreviewRow>(candidates.Count);
        var seenPhones = new HashSet<string>(StringComparer.Ordinal);
        var seenEmails = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenPlates = new HashSet<string>(StringComparer.Ordinal);
        var seenSkus = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenBarcodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var (rowNumber, validation) in candidates)
        {
            var warnings = new List<string>(validation.Warnings);
            var status = validation.Errors.Count > 0 ? "error" : "ready";
            var values = validation.Values;

            if (status == "ready" && kind == ImportKinds.Customers)
            {
                var phoneKey = ImportSchema.PhoneKey(values.GetValueOrDefault("phone"));
                var email = values.GetValueOrDefault("email");
                if (phoneKey.Length > 0)
                {
                    if (!seenPhones.Add(phoneKey)) warnings.Add("Aynı telefon birden fazla satırda; müşteri tek kayıtta birleştirilecek.");
                    else if (hints.Phones.Contains(phoneKey)) warnings.Add("Bu telefonla kayıtlı müşteri var; mevcut müşteri kullanılacak.");
                }
                if (email is not null)
                {
                    if (!seenEmails.Add(email)) warnings.Add("Aynı e-posta birden fazla satırda; müşteri tek kayıtta birleştirilecek.");
                    else if (hints.Emails.Contains(email)) warnings.Add("Bu e-postayla kayıtlı müşteri var; mevcut müşteri kullanılacak.");
                }
                if (values.GetValueOrDefault("plate") is { } plate)
                {
                    if (!seenPlates.Add(plate)) warnings.Add("Aynı plaka birden fazla satırda; mükerrer araç bağlantıları atlanacak.");
                    else if (hints.Plates.Contains(plate)) warnings.Add("Plaka sistemde kayıtlı; mevcut araç kullanılacak.");
                }
            }
            else if (status == "ready" && kind == ImportKinds.Vehicles)
            {
                var plate = values.GetValueOrDefault("plate")!;
                if (!seenPlates.Add(plate)) warnings.Add("Aynı plaka birden fazla satırda; mükerrer bağlantı atlanacak.");
                else if (hints.Plates.Contains(plate)) warnings.Add("Plaka sistemde kayıtlı; mevcut araç kullanılacak.");

                var customer = hints.ResolveCustomer(values.GetValueOrDefault("customerPhone"), values.GetValueOrDefault("customerEmail"), values.GetValueOrDefault("customerName"));
                if (customer.Kind == CustomerMatchKind.NotFound)
                    validation.Errors.Add("Müşteri bulunamadı. Önce müşteriyi içe aktarın veya telefon/e-posta ekleyin.");
                else if (customer.Kind == CustomerMatchKind.Ambiguous)
                    validation.Errors.Add("Birden fazla müşteri eşleşiyor. Telefon veya e-posta ile ayırt edin.");
                if (validation.Errors.Count > 0) status = "error";
            }
            else if (status == "ready" && kind == ImportKinds.Inventory)
            {
                var sku = values.GetValueOrDefault("sku")!;
                var barcode = values.GetValueOrDefault("barcode");
                if (!seenSkus.Add(sku) || hints.Skus.Contains(sku))
                {
                    status = "skip";
                    warnings.Add("Bu stok kodu zaten var; satır atlanacak.");
                }
                else if (barcode is not null && (!seenBarcodes.Add(barcode) || hints.Barcodes.Contains(barcode)))
                {
                    status = "skip";
                    warnings.Add("Bu barkod başka bir stok kartında kullanılıyor; satır atlanacak.");
                }
            }

            rows.Add(new ImportPreviewRow(rowNumber, values, validation.Errors, warnings, status));
        }

        return new ImportPreviewResponse(
            kind,
            fileName,
            columns,
            mapping,
            ImportSchema.Fields(kind).ToList(),
            rows,
            rows.Count,
            rows.Count(x => x.Status == "ready"),
            rows.Count(x => x.Status == "skip"),
            rows.Count(x => x.Status == "error"));
    }

    public static async Task<ImportCommitResponse> CommitAsync(
        AppDbContext db,
        string kind,
        string? fileName,
        string? idempotencyKey,
        IReadOnlyList<ImportCommitRow>? submittedRows,
        Guid? tenantId,
        Guid? userId,
        CancellationToken cancellationToken,
        Guid? branchId = null)
    {
        if (!ImportKinds.IsValid(kind)) throw new ImportException("Geçersiz içe aktarma türü.");
        if (tenantId is not Guid tenant) throw new ImportException("İşletme kapsamı bulunamadı. Lütfen yeniden giriş yapın.");
        fileName = SafeFileName(fileName);
        var key = string.IsNullOrWhiteSpace(idempotencyKey) ? Guid.NewGuid().ToString("N") : idempotencyKey.Trim();
        if (key.Length > 64) throw new ImportException("İçe aktarma anahtarı geçersiz.");

        var rows = submittedRows ?? [];
        if (rows.Count == 0) throw new ImportException("İçe aktarılacak satır seçilmedi.");
        if (rows.Count > SpreadsheetReader.MaxRows)
            throw new ImportException($"Tek seferde en fazla {SpreadsheetReader.MaxRows} satır içe aktarılabilir.");

        var existingBatch = await db.DataImportBatches.AsNoTracking()
            .SingleOrDefaultAsync(x => x.TenantId == tenant && x.IdempotencyKey == key, cancellationToken);
        if (existingBatch is not null) return FromBatch(existingBatch, duplicate: true);

        var validations = rows.Select(row => (row.RowNumber, Validation: ImportSchema.Validate(kind, row.Values ?? []))).ToList();
        var invalidRows = validations
            .Where(x => x.Validation.Errors.Count > 0)
            .Select(x => new ImportRowResult(x.RowNumber, "error", string.Join(" ", x.Validation.Errors)))
            .ToList();
        if (invalidRows.Count > 0) throw new ImportValidationException(invalidRows);

        var batchId = Guid.NewGuid();
        var transaction = db.Database.IsRelational()
            ? await db.Database.BeginTransactionAsync(cancellationToken)
            : null;
        try
        {
            var state = await LoadCommitStateAsync(db, kind, validations.Select(x => x.Validation.Values).ToList(), tenant, cancellationToken, branchId);
            var batch = new DataImportBatch
            {
                Id = batchId,
                TenantId = tenant,
                Kind = kind,
                FileName = fileName,
                IdempotencyKey = key,
                TotalRows = validations.Count
            };

            var results = new List<ImportRowResult>(validations.Count);
            foreach (var (rowNumber, validation) in validations)
            {
                var outcome = kind switch
                {
                    ImportKinds.Customers => ImportCustomerRow(db, state, validation.Values),
                    ImportKinds.Vehicles => ImportVehicleRow(db, state, validation.Values),
                    _ => ImportInventoryRow(db, state, validation.Values, rowNumber, fileName, batchId)
                };
                results.Add(new ImportRowResult(rowNumber, outcome.Status, outcome.Message));
                batch.CreatedCount += outcome.Created;
                batch.LinkedCount += outcome.Linked;
                if (outcome.Status is "skipped" or "skip") batch.SkippedCount++;
                if (outcome.Status == "failed") batch.FailedCount++;
            }

            if (batch.FailedCount > 0)
                batch.ErrorsJson = JsonSerializer.Serialize(results.Where(x => x.Status == "failed").Take(50).ToList(), ResultJson);

            db.DataImportBatches.Add(batch);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = tenant,
                UserId = userId,
                EntityType = "DataImport",
                EntityId = batch.Id,
                FieldName = kind,
                AfterValue = $"created={batch.CreatedCount};linked={batch.LinkedCount};skipped={batch.SkippedCount};failed={batch.FailedCount}",
                Reason = fileName
            });

            await db.SaveChangesAsync(cancellationToken);
            if (transaction is not null) await transaction.CommitAsync(cancellationToken);
            return new ImportCommitResponse(batch.Id, false, kind, fileName, batch.TotalRows, batch.CreatedCount, batch.LinkedCount, batch.SkippedCount, batch.FailedCount, results);
        }
        catch (DbUpdateException) when (db.Database.IsRelational())
        {
            if (transaction is not null) await transaction.RollbackAsync(cancellationToken);
            db.ChangeTracker.Clear();
            var raced = await db.DataImportBatches.AsNoTracking()
                .SingleOrDefaultAsync(x => x.TenantId == tenant && x.IdempotencyKey == key, cancellationToken);
            if (raced is not null) return FromBatch(raced, duplicate: true);
            throw;
        }
        finally
        {
            if (transaction is not null) await transaction.DisposeAsync();
        }
    }

    private static ImportCommitResponse FromBatch(DataImportBatch batch, bool duplicate)
    {
        var rows = new List<ImportRowResult>();
        if (!string.IsNullOrWhiteSpace(batch.ErrorsJson))
        {
            try
            {
                rows = JsonSerializer.Deserialize<List<ImportRowResult>>(batch.ErrorsJson, ResultJson) ?? [];
            }
            catch (JsonException)
            {
                rows = [];
            }
        }
        return new ImportCommitResponse(batch.Id, duplicate, batch.Kind, batch.FileName, batch.TotalRows,
            batch.CreatedCount, batch.LinkedCount, batch.SkippedCount, batch.FailedCount, rows);
    }

    private static async Task<CommitState> LoadCommitStateAsync(AppDbContext db, string kind, List<Dictionary<string, string?>> rows, Guid tenantId, CancellationToken cancellationToken, Guid? branchId = null)
    {
        var state = new CommitState(tenantId, branchId);
        if (kind is ImportKinds.Customers or ImportKinds.Vehicles)
        {
            var customers = await db.Customers.ToListAsync(cancellationToken);
            foreach (var customer in customers) state.AddCustomer(customer);
            var links = await db.CustomerVehicles.AsNoTracking().ToListAsync(cancellationToken);
            foreach (var link in links) state.Links.Add((link.CustomerId, link.VehicleId));

            var plates = rows.Select(x => x.GetValueOrDefault("plate"))
                .Where(x => !string.IsNullOrWhiteSpace(x))
                .Select(x => x!)
                .Distinct(StringComparer.Ordinal)
                .ToList();
            if (plates.Count > 0)
            {
                var histories = await db.VehiclePlateHistories.AsNoTracking()
                    .Where(x => x.ValidTo == null && plates.Contains(x.Plate))
                    .ToListAsync(cancellationToken);
                var vehicleIds = histories.Select(x => x.VehicleId).Distinct().ToList();
                var vehicles = vehicleIds.Count == 0
                    ? []
                    : await db.Vehicles.Where(x => vehicleIds.Contains(x.Id)).ToListAsync(cancellationToken);
                var byId = vehicles.ToDictionary(x => x.Id);
                foreach (var history in histories)
                {
                    if (byId.TryGetValue(history.VehicleId, out var vehicle)) state.AddVehicle(vehicle, history.Plate);
                }
            }
        }

        if (kind == ImportKinds.Inventory)
        {
            var parts = await db.InventoryParts.ToListAsync(cancellationToken);
            foreach (var part in parts) state.AddPart(part);
        }
        return state;
    }

    private static RowOutcome ImportCustomerRow(AppDbContext db, CommitState state, Dictionary<string, string?> values)
    {
        var phone = values.GetValueOrDefault("phone");
        var email = values.GetValueOrDefault("email");
        var phoneKey = ImportSchema.PhoneKey(phone);
        var match = state.FindCustomer(phoneKey, email);
        if (match.Conflict)
            return RowOutcome.Fail("Telefon ve e-posta farklı müşterilere ait. Satırı düzeltip tekrar deneyin.");

        var created = 0;
        var linked = 0;
        var customer = match.Value ?? state.FindUniqueCustomerByName(values);
        if (customer is null)
        {
            var firstName = values.GetValueOrDefault("firstName") ?? "";
            var lastName = values.GetValueOrDefault("lastName") ?? "";
            var companyName = values.GetValueOrDefault("companyName");
            customer = new Customer
            {
                FirstName = firstName,
                LastName = lastName,
                CompanyName = companyName,
                Phone = phone,
                Email = email,
                Notes = values.GetValueOrDefault("notes"),
                TenantId = state.TenantId
            };
            db.Customers.Add(customer);
            state.AddCustomer(customer);
            created++;
        }

        var plate = values.GetValueOrDefault("plate");
        if (plate is not null)
        {
            var vehicle = state.FindVehicle(plate);
            if (vehicle is null)
            {
                var createdVehicle = new Vehicle
                {
                    Plate = plate,
                    Vin = values.GetValueOrDefault("vin")?.ToUpperInvariant(),
                    Make = values.GetValueOrDefault("make"),
                    Model = values.GetValueOrDefault("model"),
                    ModelYear = ParseInt(values.GetValueOrDefault("modelYear"))
                };
                db.Vehicles.Add(createdVehicle);
                db.VehiclePlateHistories.Add(new VehiclePlateHistory { VehicleId = createdVehicle.Id, Plate = plate });
                state.AddVehicle(createdVehicle, plate);
                vehicle = createdVehicle;
                created++;
            }
            else
            {
                vehicle.Vin ??= values.GetValueOrDefault("vin")?.ToUpperInvariant();
                vehicle.Make ??= values.GetValueOrDefault("make");
                vehicle.Model ??= values.GetValueOrDefault("model");
                vehicle.ModelYear ??= ParseInt(values.GetValueOrDefault("modelYear"));
            }

            if (state.Links.Add((customer.Id, vehicle.Id)))
            {
                db.CustomerVehicles.Add(new CustomerVehicle { CustomerId = customer.Id, VehicleId = vehicle.Id, TenantId = state.TenantId });
                linked++;
            }
        }

        if (created > 0) return RowOutcome.Create(created, linked, linked > 0 ? "Müşteri ve araç kaydedildi." : "Müşteri kaydedildi.");
        if (linked > 0) return RowOutcome.Link("Mevcut müşteriye araç bağlandı.");
        return RowOutcome.Skip("Müşteri ve araç zaten kayıtlı.");
    }

    private static RowOutcome ImportVehicleRow(AppDbContext db, CommitState state, Dictionary<string, string?> values)
    {
        var plate = values.GetValueOrDefault("plate")!;
        var match = state.ResolveCustomer(values.GetValueOrDefault("customerPhone"), values.GetValueOrDefault("customerEmail"), values.GetValueOrDefault("customerName"));
        if (match.Kind == CustomerMatchKind.NotFound) return RowOutcome.Fail("Müşteri bulunamadı. Önce müşteriyi içe aktarın.");
        if (match.Kind == CustomerMatchKind.Ambiguous) return RowOutcome.Fail("Birden fazla müşteri eşleşiyor. Telefon veya e-posta ekleyin.");

        var created = 0;
        var linked = 0;
        var customer = match.Value!;
        var vehicle = state.FindVehicle(plate);
        if (vehicle is null)
        {
            vehicle = new Vehicle
            {
                Plate = plate,
                Vin = values.GetValueOrDefault("vin")?.ToUpperInvariant(),
                Make = values.GetValueOrDefault("make"),
                Model = values.GetValueOrDefault("model"),
                ModelYear = ParseInt(values.GetValueOrDefault("modelYear"))
            };
            db.Vehicles.Add(vehicle);
            db.VehiclePlateHistories.Add(new VehiclePlateHistory { VehicleId = vehicle.Id, Plate = plate });
            state.AddVehicle(vehicle, plate);
            created++;
        }
        else
        {
            vehicle.Vin ??= values.GetValueOrDefault("vin")?.ToUpperInvariant();
            vehicle.Make ??= values.GetValueOrDefault("make");
            vehicle.Model ??= values.GetValueOrDefault("model");
            vehicle.ModelYear ??= ParseInt(values.GetValueOrDefault("modelYear"));
        }

        if (state.Links.Add((customer.Id, vehicle.Id)))
        {
            db.CustomerVehicles.Add(new CustomerVehicle { CustomerId = customer.Id, VehicleId = vehicle.Id, TenantId = state.TenantId });
            linked++;
        }

        if (created > 0) return RowOutcome.Create(created, linked, linked > 0 ? "Araç kaydedildi ve müşteriye bağlandı." : "Araç kaydedildi.");
        if (linked > 0) return RowOutcome.Link("Mevcut araca müşteri bağlantısı eklendi.");
        return RowOutcome.Skip("Araç ve müşteri bağlantısı zaten kayıtlı.");
    }

    private static RowOutcome ImportInventoryRow(AppDbContext db, CommitState state, Dictionary<string, string?> values, int rowNumber, string fileName, Guid batchId)
    {
        var sku = values.GetValueOrDefault("sku")!;
        var barcode = values.GetValueOrDefault("barcode");
        if (state.FindPart(sku, barcode) is not null) return RowOutcome.Skip("Bu stok kodu veya barkod zaten kayıtlı.");
        if (state.Skus.Contains(sku)) return RowOutcome.Skip("Bu stok kodu dosyada birden fazla kez geçiyor.");
        if (barcode is not null && state.Barcodes.Contains(barcode)) return RowOutcome.Skip("Bu barkod başka bir satırda kullanılıyor.");

        var part = new InventoryPart
        {
            TenantId = state.TenantId,
            Sku = sku,
            Barcode = barcode,
            Name = values.GetValueOrDefault("name")!,
            Size = values.GetValueOrDefault("size"),
            Unit = values.GetValueOrDefault("unit"),
            UnitsPerPackage = ParseInt(values.GetValueOrDefault("unitsPerPackage")),
            QuantityOnHand = ParseDecimal(values.GetValueOrDefault("quantityOnHand")),
            ReorderLevel = ParseDecimal(values.GetValueOrDefault("reorderLevel")),
            CostPrice = ParseDecimal(values.GetValueOrDefault("costPrice")),
            SalePrice = ParseDecimal(values.GetValueOrDefault("salePrice"))
        };
        db.InventoryParts.Add(part);
        state.AddPart(part);

        if (part.QuantityOnHand != 0)
        {
            if (state.BranchId is Guid importBranch)
                db.BranchStocks.Add(new BranchStock { TenantId = state.TenantId, BranchId = importBranch, PartId = part.Id, QuantityOnHand = part.QuantityOnHand });
            db.StockMovements.Add(new StockMovement
            {
                TenantId = state.TenantId,
                PartId = part.Id,
                QuantityDelta = part.QuantityOnHand,
                Reason = $"İçe aktarma · {fileName}",
                IdempotencyKey = $"import:{batchId}:{rowNumber}"
            });
        }
        return RowOutcome.Create(1, 0, "Stok kartı oluşturuldu.");
    }

    private static async Task<PreviewHints> LoadHintsAsync(AppDbContext db, string kind, List<ImportRowValidation> rows, CancellationToken cancellationToken)
    {
        var hints = new PreviewHints();
        if (kind is ImportKinds.Customers or ImportKinds.Vehicles)
        {
            var customers = await db.Customers.AsNoTracking()
                .Select(x => new { x.Phone, x.Email, x.FirstName, x.LastName, x.CompanyName })
                .ToListAsync(cancellationToken);
            foreach (var customer in customers)
            {
                var phoneKey = ImportSchema.PhoneKey(customer.Phone);
                if (phoneKey.Length > 0) hints.Phones.Add(phoneKey);
                if (!string.IsNullOrWhiteSpace(customer.Email)) hints.Emails.Add(customer.Email);
                var name = ImportSchema.NameKey($"{customer.FirstName} {customer.LastName}".Trim());
                var company = ImportSchema.NameKey(customer.CompanyName);
                if (name.Length > 0) hints.CustomersByName[name] = hints.CustomersByName.GetValueOrDefault(name) + 1;
                if (company.Length > 0) hints.CustomersByName[company] = hints.CustomersByName.GetValueOrDefault(company) + 1;
            }
            var plates = rows.Select(x => x.Values.GetValueOrDefault("plate"))
                .Where(x => !string.IsNullOrWhiteSpace(x))
                .Select(x => x!)
                .Distinct(StringComparer.Ordinal)
                .ToList();
            if (plates.Count > 0)
            {
                hints.Plates = (await db.VehiclePlateHistories.AsNoTracking()
                    .Where(x => x.ValidTo == null && plates.Contains(x.Plate))
                    .Select(x => x.Plate)
                    .ToListAsync(cancellationToken)).ToHashSet(StringComparer.Ordinal);
            }
        }
        else if (kind == ImportKinds.Inventory)
        {
            var parts = await db.InventoryParts.AsNoTracking().Select(x => new { x.Sku, x.Barcode }).ToListAsync(cancellationToken);
            foreach (var part in parts)
            {
                if (!string.IsNullOrWhiteSpace(part.Sku)) hints.Skus.Add(part.Sku);
                if (!string.IsNullOrWhiteSpace(part.Barcode)) hints.Barcodes.Add(part.Barcode);
            }
        }
        return hints;
    }

    private static int? ParseInt(string? value) =>
        value is not null && ImportSchema.TryParseInteger(value, out var parsed) ? parsed : null;

    private static decimal ParseDecimal(string? value) =>
        value is not null && ImportSchema.TryParseDecimal(value, out var parsed) ? parsed : 0;

    private static string SafeFileName(string? fileName)
    {
        var name = (fileName ?? "").Replace('\\', '/');
        name = name[(name.LastIndexOf('/') + 1)..].Trim();
        name = new string(name.Where(c => !char.IsControl(c)).ToArray());
        if (string.IsNullOrWhiteSpace(name)) name = "İçe aktarma";
        return name.Length > 120 ? name[..120] : name;
    }

    private sealed record RowOutcome(string Status, string? Message, int Created, int Linked)
    {
        public static RowOutcome Create(int created, int linked, string message) => new("created", message, created, linked);
        public static RowOutcome Link(string message) => new("linked", message, 0, 1);
        public static RowOutcome Skip(string message) => new("skipped", message, 0, 0);
        public static RowOutcome Fail(string message) => new("failed", message, 0, 0);
    }

    private enum CustomerMatchKind { None, Found, NotFound, Ambiguous }
    private sealed class CustomerMatch
    {
        public Customer? Value { get; init; }
        public CustomerMatchKind Kind { get; init; }
        public bool Conflict { get; init; }
    }

    private sealed class CommitState(Guid tenantId, Guid? branchId = null)
    {
        public Guid TenantId { get; } = tenantId;
        public Guid? BranchId { get; } = branchId;
        public Dictionary<string, Customer> ByPhone { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, Customer> ByEmail { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, List<Customer>> ByName { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, Vehicle> ByPlate { get; } = new(StringComparer.Ordinal);
        public HashSet<(Guid CustomerId, Guid VehicleId)> Links { get; } = [];
        public Dictionary<string, InventoryPart> BySku { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, InventoryPart> ByBarcode { get; } = new(StringComparer.OrdinalIgnoreCase);
        public HashSet<string> Skus => BySku.Keys.ToHashSet(StringComparer.OrdinalIgnoreCase);
        public HashSet<string> Barcodes => ByBarcode.Keys.ToHashSet(StringComparer.OrdinalIgnoreCase);

        public void AddCustomer(Customer customer)
        {
            var phoneKey = ImportSchema.PhoneKey(customer.Phone);
            if (phoneKey.Length > 0) ByPhone.TryAdd(phoneKey, customer);
            if (!string.IsNullOrWhiteSpace(customer.Email)) ByEmail.TryAdd(customer.Email, customer);
            foreach (var key in NameKeys(customer))
            {
                if (!ByName.TryGetValue(key, out var list)) ByName[key] = list = [];
                if (list.All(x => x.Id != customer.Id)) list.Add(customer);
            }
        }

        public (Customer? Value, bool Conflict) FindCustomer(string phoneKey, string? email)
        {
            Customer? byPhone = null;
            Customer? byEmail = null;
            if (phoneKey.Length > 0) ByPhone.TryGetValue(phoneKey, out byPhone);
            if (!string.IsNullOrWhiteSpace(email)) ByEmail.TryGetValue(email, out byEmail);
            if (byPhone is not null && byEmail is not null && byPhone.Id != byEmail.Id) return (null, true);
            return (byPhone ?? byEmail, false);
        }

        public Customer? FindUniqueCustomerByName(Dictionary<string, string?> values)
        {
            var fullName = ImportSchema.NameKey($"{values.GetValueOrDefault("firstName")} {values.GetValueOrDefault("lastName")}");
            var company = ImportSchema.NameKey(values.GetValueOrDefault("companyName"));
            foreach (var key in new[] { fullName, company })
            {
                if (key.Length == 0) continue;
                if (ByName.TryGetValue(key, out var list) && list.Count == 1) return list[0];
            }
            return null;
        }

        public CustomerMatch ResolveCustomer(string? phone, string? email, string? name)
        {
            var match = FindCustomer(ImportSchema.PhoneKey(phone), email);
            if (match.Conflict) return new CustomerMatch { Kind = CustomerMatchKind.Ambiguous };
            if (match.Value is not null) return new CustomerMatch { Value = match.Value, Kind = CustomerMatchKind.Found };
            if (string.IsNullOrWhiteSpace(name)) return new CustomerMatch { Kind = CustomerMatchKind.NotFound };
            var key = ImportSchema.NameKey(name);
            if (!ByName.TryGetValue(key, out var list) || list.Count == 0) return new CustomerMatch { Kind = CustomerMatchKind.NotFound };
            return list.Count == 1
                ? new CustomerMatch { Value = list[0], Kind = CustomerMatchKind.Found }
                : new CustomerMatch { Kind = CustomerMatchKind.Ambiguous };
        }

        public Vehicle? FindVehicle(string plate)
        {
            ByPlate.TryGetValue(plate, out var vehicle);
            return vehicle;
        }

        public void AddVehicle(Vehicle vehicle, string plate) => ByPlate[plate] = vehicle;

        public InventoryPart? FindPart(string sku, string? barcode)
        {
            if (BySku.TryGetValue(sku, out var part)) return part;
            return barcode is not null && ByBarcode.TryGetValue(barcode, out part) ? part : null;
        }

        public void AddPart(InventoryPart part)
        {
            BySku[part.Sku] = part;
            if (!string.IsNullOrWhiteSpace(part.Barcode)) ByBarcode[part.Barcode] = part;
        }

        private static IEnumerable<string> NameKeys(Customer customer)
        {
            var person = ImportSchema.NameKey($"{customer.FirstName} {customer.LastName}");
            if (person.Length > 0) yield return person;
            var company = ImportSchema.NameKey(customer.CompanyName);
            if (company.Length > 0) yield return company;
        }
    }

    private sealed class PreviewHints
    {
        public HashSet<string> Phones { get; } = new(StringComparer.Ordinal);
        public HashSet<string> Emails { get; } = new(StringComparer.OrdinalIgnoreCase);
        public HashSet<string> Plates { get; set; } = new(StringComparer.Ordinal);
        public HashSet<string> Skus { get; } = new(StringComparer.OrdinalIgnoreCase);
        public HashSet<string> Barcodes { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, int> CustomersByName { get; } = new(StringComparer.Ordinal);

        public (CustomerMatchKind Kind, bool Ambiguous) ResolveCustomer(string? phone, string? email, string? name)
        {
            if (!string.IsNullOrWhiteSpace(phone) && Phones.Contains(ImportSchema.PhoneKey(phone))) return (CustomerMatchKind.Found, false);
            if (!string.IsNullOrWhiteSpace(email) && Emails.Contains(email)) return (CustomerMatchKind.Found, false);
            if (string.IsNullOrWhiteSpace(name)) return (CustomerMatchKind.NotFound, false);
            var key = ImportSchema.NameKey(name);
            var count = CustomersByName.GetValueOrDefault(key);
            return count switch
            {
                0 => (CustomerMatchKind.NotFound, false),
                1 => (CustomerMatchKind.Found, false),
                _ => (CustomerMatchKind.Ambiguous, true)
            };
        }
    }
}
