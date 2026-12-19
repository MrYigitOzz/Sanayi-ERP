using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// KVKK data-subject operations for one customer card. Export returns the customer's
/// personal data from the current tenant only. Anonymization removes direct
/// identifiers and free-text personal data, but keeps work orders, cash records,
/// service documents, vehicles and audit evidence that are subject to legal
/// retention or that are shared across businesses.
/// </summary>
public static class CustomerPrivacy
{
    public const string ExportFormat = "servis360-kvkk-export-v1";
    public const string AnonymizeConfirmation = "ANONİMLEŞTİR";
    public const int MinimumReasonLength = 10;
    public const int MaximumReasonLength = 1000;

    private const string Redacted = "[gizlendi]";
    private const string RedactedEmail = "anonim@silinmis.invalid";
    private static readonly JsonSerializerOptions ExportJson = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static async Task<PrivacyExportFile?> ExportAsync(
        AppDbContext db,
        TenantScope scope,
        Guid customerId,
        CancellationToken cancellationToken = default)
    {
        if (scope.TenantId is not Guid tenantId) return null;

        var customer = await db.Customers.AsNoTracking().SingleOrDefaultAsync(x => x.Id == customerId, cancellationToken);
        if (customer is null) return null;

        var business = await db.Businesses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == tenantId, cancellationToken);
        var vehicleIds = await db.CustomerVehicles.AsNoTracking()
            .Where(x => x.CustomerId == customerId)
            .Select(x => x.VehicleId)
            .ToListAsync(cancellationToken);
        var vehicles = await db.Vehicles.AsNoTracking()
            .Where(x => vehicleIds.Contains(x.Id))
            .OrderBy(x => x.Plate)
            .ToListAsync(cancellationToken);
        var orders = await db.WorkOrders.AsNoTracking()
            .Where(x => x.CustomerId == customerId)
            .OrderByDescending(x => x.OpenedAt)
            .ToListAsync(cancellationToken);
        var orderIds = orders.Select(x => x.Id).ToList();
        var lines = await db.WorkOrderLines.AsNoTracking()
            .Where(x => orderIds.Contains(x.WorkOrderId))
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
        var diagnoses = await db.WorkOrderDiagnoses.AsNoTracking()
            .Where(x => orderIds.Contains(x.WorkOrderId))
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
        var activities = await db.WorkOrderActivities.AsNoTracking()
            .Where(x => orderIds.Contains(x.WorkOrderId))
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
        var qualityChecks = await db.WorkOrderQualityCheckItems.AsNoTracking()
            .Where(x => orderIds.Contains(x.WorkOrderId))
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
        var statusChanges = await db.WorkOrderStatusChanges.AsNoTracking()
            .Where(x => orderIds.Contains(x.WorkOrderId))
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
        var documents = await db.WorkOrderDocuments.AsNoTracking()
            .Where(x => orderIds.Contains(x.WorkOrderId))
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
        var appointments = await db.Appointments.AsNoTracking()
            .Where(x => x.CustomerId == customerId)
            .OrderByDescending(x => x.StartsAt)
            .ToListAsync(cancellationToken);
        var invites = await db.PortalInvites.AsNoTracking()
            .Where(x => x.CustomerId == customerId)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
        var sharedRecords = await db.SharedServiceRecords.AsNoTracking()
            .Where(x => vehicleIds.Contains(x.VehicleId))
            .OrderByDescending(x => x.ServicedAt)
            .ToListAsync(cancellationToken);
        var auditRows = await db.AuditEvents.AsNoTracking()
            .Where(x => x.TenantId == tenantId
                && ((x.EntityType == "Customer" && x.EntityId == customerId)
                    || (x.EntityType == "WorkOrder" && orderIds.Contains(x.EntityId))))
            .OrderBy(x => x.ChangedAt)
            .Select(x => new AuditInfo(x.ChangedAt, x.EntityType, x.EntityId, x.FieldName, x.BeforeValue, x.AfterValue, x.Reason))
            .ToListAsync(cancellationToken);

        var linesByOrder = lines.ToLookup(x => x.WorkOrderId);
        var diagnosesByOrder = diagnoses.ToLookup(x => x.WorkOrderId);
        var activitiesByOrder = activities.ToLookup(x => x.WorkOrderId);
        var checksByOrder = qualityChecks.ToLookup(x => x.WorkOrderId);
        var statusByOrder = statusChanges.ToLookup(x => x.WorkOrderId);
        var documentsByOrder = documents.ToLookup(x => x.WorkOrderId);

        var export = new PrivacyExport(
            ExportFormat,
            DateTimeOffset.UtcNow,
            new BusinessInfo(business?.Name ?? "", business?.Slug ?? ""),
            new CustomerInfo(customer.Id, customer.FirstName, customer.LastName, customer.CompanyName, DisplayName(customer),
                customer.Phone, customer.Email, customer.Notes, customer.CreatedAt, customer.AnonymizedAt,
                customer.Kind, customer.TaxNumber, customer.TaxOffice, customer.ContactName),
            vehicles.Select(x => new VehicleInfo(x.Id, x.Plate, x.Vin, x.Make, x.Model, x.ModelYear, x.CreatedAt)).ToList(),
            orders.Select(order => new WorkOrderInfo(
                order.Id,
                order.Number,
                order.Status.ToString(),
                order.OpenedAt,
                order.CompletedAt,
                order.DeliveredAt,
                order.Mileage,
                order.CustomerComplaint,
                order.DamageNotes,
                order.InternalNotes,
                linesByOrder[order.Id].Select(x => new WorkOrderLineInfo(x.Type.ToString(), x.Description, x.Quantity, x.UnitPrice)).ToList(),
                diagnosesByOrder[order.Id].Select(x => new DiagnosisInfo(x.VehicleArea, x.IssueType, x.Outcome, x.Note, x.ShareWithOwner, x.CreatedAt)).ToList(),
                activitiesByOrder[order.Id].Select(x => new ActivityInfo(x.Type, x.Summary, x.Note, x.ShareWithOwner, x.DueAtMileage, x.DueAt, x.CreatedAt)).ToList(),
                checksByOrder[order.Id].Select(x => new QualityCheckInfo(x.Code, x.Label, x.Result, x.Note, x.CheckedAt, x.ShareWithOwner)).ToList(),
                statusByOrder[order.Id].Select(x => new StatusChangeInfo(x.FromStatus?.ToString(), x.ToStatus.ToString(), x.Note, x.CreatedAt)).ToList(),
                documentsByOrder[order.Id].Select(x => new DocumentInfo(
                    x.Id,
                    x.FileName,
                    x.ContentType,
                    x.SizeBytes,
                    x.Category,
                    x.SharedWithOwner,
                    x.CreatedAt,
                    $"/api/v1/work-orders/{order.Id}/documents/{x.Id}")).ToList()))
                .ToList(),
            appointments.Select(x => new AppointmentInfo(x.Id, x.VehicleId, x.StartsAt, x.Reason, x.Status, x.CreatedAt)).ToList(),
            invites.Select(x => new PortalInviteInfo(x.Id, x.Email, x.CreatedAt, x.ExpiresAt, x.RedeemedAt)).ToList(),
            sharedRecords.Select(x => new SharedRecordInfo(x.Id, x.WorkOrderId, x.Summary, x.Mileage, x.ServicedAt, x.DocumentsShared)).ToList(),
            auditRows,
            new RetentionInfo(
                "İş emirleri, kasa/finans kayıtları, servis belgeleri ve denetim kayıtları yasal saklama yükümlülüğü nedeniyle 10 yıl saklanır.",
                "Araç kaydı işletmeler arası ortak kullanıldığı için silinmez; müşteriyle bağlantısı anonimleştirilmiş müşteri kartı üzerinden korunur.",
                "Yedek kopyalardaki veriler yedek döngüsüne uygun olarak en geç 90 gün içinde silinir."));

        var content = JsonSerializer.SerializeToUtf8Bytes(export, ExportJson);
        db.AuditEvents.Add(new AuditEvent
        {
            TenantId = tenantId,
            UserId = scope.UserId,
            EntityType = "Customer",
            EntityId = customerId,
            FieldName = "DataExport",
            BeforeValue = null,
            AfterValue = $"KVKK veri özeti indirildi. İş emri: {orders.Count}, belge: {documents.Count}, randevu: {appointments.Count}.",
            Reason = "Veri sahibi talebi kapsamında dışa aktarma."
        });
        await db.SaveChangesAsync(cancellationToken);
        return new PrivacyExportFile(content, $"kvkk-veri-ozeti-{customerId:N}.json", orders.Count, documents.Count);
    }

    public static async Task<AnonymizationResult?> AnonymizeAsync(
        AppDbContext db,
        TenantScope scope,
        Guid customerId,
        string reason,
        CancellationToken cancellationToken = default)
    {
        if (scope.TenantId is not Guid tenantId) return null;
        var trimmedReason = reason.Trim();
        if (trimmedReason.Length is < MinimumReasonLength or > MaximumReasonLength)
            throw new ArgumentException($"Anonimleştirme gerekçesi {MinimumReasonLength}–{MaximumReasonLength} karakter olmalı.", nameof(reason));

        var customer = await db.Customers.SingleOrDefaultAsync(x => x.Id == customerId, cancellationToken);
        if (customer is null) return null;
        if (customer.AnonymizedAt is not null)
            return new AnonymizationResult(customer.Id, customer.AnonymizedAt.Value, true, 0, 0, 0, 0, 0, 0);

        var now = DateTimeOffset.UtcNow;
        var identifiers = BuildIdentifiers(customer);
        var email = customer.Email?.Trim().ToLowerInvariant();
        var vehicleIds = await db.CustomerVehicles
            .Where(x => x.CustomerId == customerId)
            .Select(x => x.VehicleId)
            .ToListAsync(cancellationToken);
        var portalUserIds = new List<Guid>();
        if (!string.IsNullOrWhiteSpace(email))
        {
            portalUserIds = await db.Users.AsNoTracking()
                .Where(x => x.Email.ToLower() == email)
                .Select(x => x.Id)
                .ToListAsync(cancellationToken);
        }

        var ownerships = await db.VehicleOwnerships
            .Where(x => x.ValidTo == null && vehicleIds.Contains(x.VehicleId) && portalUserIds.Contains(x.UserId))
            .ToListAsync(cancellationToken);
        foreach (var ownership in ownerships) ownership.ValidTo = now;

        var grants = await db.HistoryGrants
            .Where(x => x.RevokedAt == null && vehicleIds.Contains(x.VehicleId) && portalUserIds.Contains(x.OwnerUserId))
            .ToListAsync(cancellationToken);
        foreach (var grant in grants) grant.RevokedAt = now;

        var invites = await db.PortalInvites.Where(x => x.CustomerId == customerId).ToListAsync(cancellationToken);
        db.PortalInvites.RemoveRange(invites);

        var orders = await db.WorkOrders.Where(x => x.CustomerId == customerId).ToListAsync(cancellationToken);
        var orderIds = orders.Select(x => x.Id).ToList();
        foreach (var order in orders)
        {
            order.CustomerComplaint = Redact(order.CustomerComplaint, identifiers);
            order.DamageNotes = Redact(order.DamageNotes, identifiers);
            order.InternalNotes = Redact(order.InternalNotes, identifiers);
        }

        var lines = await db.WorkOrderLines.Where(x => orderIds.Contains(x.WorkOrderId)).ToListAsync(cancellationToken);
        foreach (var line in lines) line.Description = Redact(line.Description, identifiers) ?? line.Description;

        var diagnoses = await db.WorkOrderDiagnoses.Where(x => orderIds.Contains(x.WorkOrderId)).ToListAsync(cancellationToken);
        foreach (var diagnosis in diagnoses) diagnosis.Note = Redact(diagnosis.Note, identifiers);

        var activities = await db.WorkOrderActivities.Where(x => orderIds.Contains(x.WorkOrderId)).ToListAsync(cancellationToken);
        foreach (var activity in activities)
        {
            activity.Summary = Redact(activity.Summary, identifiers) ?? activity.Summary;
            activity.Note = Redact(activity.Note, identifiers);
        }

        var qualityChecks = await db.WorkOrderQualityCheckItems.Where(x => orderIds.Contains(x.WorkOrderId)).ToListAsync(cancellationToken);
        foreach (var check in qualityChecks) check.Note = Redact(check.Note, identifiers);

        var statusChanges = await db.WorkOrderStatusChanges.Where(x => orderIds.Contains(x.WorkOrderId)).ToListAsync(cancellationToken);
        foreach (var change in statusChanges) change.Note = Redact(change.Note, identifiers);

        var documents = await db.WorkOrderDocuments.Where(x => orderIds.Contains(x.WorkOrderId)).ToListAsync(cancellationToken);
        foreach (var document in documents) document.FileName = Redact(document.FileName, identifiers) ?? document.FileName;

        var cashEntries = await db.CashEntries
            .Where(x => x.WorkOrderId != null && orderIds.Contains(x.WorkOrderId.Value))
            .ToListAsync(cancellationToken);
        foreach (var entry in cashEntries) entry.Description = Redact(entry.Description, identifiers) ?? entry.Description;

        var appointments = await db.Appointments.Where(x => x.CustomerId == customerId).ToListAsync(cancellationToken);
        var cancelledAppointments = 0;
        foreach (var appointment in appointments)
        {
            appointment.Reason = Redact(appointment.Reason, identifiers);
            if (appointment.StartsAt > now && appointment.Status != "Cancelled")
            {
                appointment.Status = "Cancelled";
                cancelledAppointments++;
            }
        }

        var sharedRecords = await db.SharedServiceRecords.Where(x => vehicleIds.Contains(x.VehicleId)).ToListAsync(cancellationToken);
        foreach (var record in sharedRecords) record.Summary = Redact(record.Summary, identifiers) ?? record.Summary;

        var outboxMessages = new List<EmailOutbox>();
        if (!string.IsNullOrWhiteSpace(email))
        {
            outboxMessages = await db.EmailOutbox.Where(x => x.To.ToLower() == email).ToListAsync(cancellationToken);
        }
        foreach (var message in outboxMessages)
        {
            message.To = RedactedEmail;
            message.Subject = "KVKK kapsamında anonimleştirildi";
            message.Body = "Alıcı verisi KVKK silme talebi kapsamında anonimleştirildi.";
            message.Status = "Cancelled";
            message.LastError = null;
            message.NextAttemptAt = null;
        }

        // Audit metadata is kept as legal evidence, but values that repeat the
        // customer's identifiers are redacted. The record of who changed what and
        // when remains intact.
        var auditRows = await db.AuditEvents
            .Where(x => x.TenantId == tenantId
                && ((x.EntityType == "Customer" && x.EntityId == customerId)
                    || (x.EntityType == "WorkOrder" && orderIds.Contains(x.EntityId))))
            .ToListAsync(cancellationToken);
        foreach (var audit in auditRows)
        {
            audit.BeforeValue = Redact(audit.BeforeValue, identifiers);
            audit.AfterValue = Redact(audit.AfterValue, identifiers);
            audit.Reason = Redact(audit.Reason, identifiers) ?? audit.Reason;
        }

        customer.FirstName = "Anonim";
        customer.LastName = "Müşteri";
        customer.CompanyName = null;
        customer.Kind = "Individual";
        customer.TaxNumber = null;
        customer.TaxOffice = null;
        customer.ContactName = null;
        customer.Phone = null;
        customer.Email = null;
        customer.Notes = null;
        customer.AnonymizedAt = now;

        // The operator's free-text reason is evidence but must not re-introduce the
        // identifiers that were just removed.
        var auditReason = Redact(trimmedReason, identifiers) ?? trimmedReason;
        db.AuditEvents.Add(new AuditEvent
        {
            TenantId = tenantId,
            UserId = scope.UserId,
            EntityType = "Customer",
            EntityId = customerId,
            FieldName = "Anonymization",
            BeforeValue = "Aktif müşteri kaydı",
            AfterValue = $"Anonimleştirildi. İş emri: {orders.Count}, belge: {documents.Count}, kasa kaydı: {cashEntries.Count}; yasal saklama nedeniyle korundu.",
            Reason = auditReason
        });
        await db.SaveChangesAsync(cancellationToken);
        return new AnonymizationResult(customer.Id, now, false, orders.Count, invites.Count, ownerships.Count, grants.Count, documents.Count, cancelledAppointments);
    }

    private static string DisplayName(Customer customer) =>
        string.IsNullOrWhiteSpace(customer.CompanyName)
            ? $"{customer.FirstName} {customer.LastName}".Trim()
            : customer.CompanyName!;

    private static List<string> BuildIdentifiers(Customer customer)
    {
        var values = new List<string>();
        Add(customer.FirstName);
        Add(customer.LastName);
        Add(customer.CompanyName);
        Add(customer.TaxNumber);
        Add(customer.ContactName);
        Add(customer.Phone);
        Add(customer.Email);
        var fullName = $"{customer.FirstName} {customer.LastName}".Trim();
        if (fullName.Contains(' ')) Add(fullName);
        if (customer.Phone is { Length: > 0 } phone)
        {
            Add(phone.Replace(" ", "").Replace("-", "").Replace("(", "").Replace(")", ""));
        }
        if (customer.Email is { Length: > 0 } email && email.Contains('@'))
        {
            Add(email[..email.IndexOf('@')]);
        }
        var originals = values.ToList();
        foreach (var value in originals)
        {
            var folded = FoldTurkish(value);
            if (!string.Equals(folded, value, StringComparison.Ordinal)) values.Add(folded);
        }
        return values
            .Where(x => x.Length >= 2)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderByDescending(x => x.Length)
            .ToList();

        void Add(string? value)
        {
            if (!string.IsNullOrWhiteSpace(value)) values.Add(value.Trim());
        }
    }

    private static string FoldTurkish(string value) => value
        .Replace('ı', 'i')
        .Replace('İ', 'I')
        .Replace('ş', 's')
        .Replace('Ş', 'S')
        .Replace('ğ', 'g')
        .Replace('Ğ', 'G')
        .Replace('ü', 'u')
        .Replace('Ü', 'U')
        .Replace('ö', 'o')
        .Replace('Ö', 'O')
        .Replace('ç', 'c')
        .Replace('Ç', 'C');

    private static string? Redact(string? value, IReadOnlyList<string> identifiers)
    {
        if (string.IsNullOrWhiteSpace(value)) return value;
        var result = value;
        foreach (var identifier in identifiers)
        {
            var pattern = $@"(?<![\p{{L}}\p{{N}}]){Regex.Escape(identifier)}(?![\p{{L}}\p{{N}}])";
            result = Regex.Replace(result, pattern, Redacted, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromSeconds(1));
        }
        return result;
    }
}

public sealed record PrivacyExportFile(byte[] Content, string FileName, int WorkOrderCount, int DocumentCount);

public sealed record AnonymizationResult(
    Guid CustomerId,
    DateTimeOffset AnonymizedAt,
    bool AlreadyAnonymized,
    int AnonymizedWorkOrders,
    int RevokedPortalInvites,
    int RevokedPortalOwnerships,
    int RevokedHistoryGrants,
    int RedactedDocuments,
    int CancelledAppointments);

public sealed record PrivacyExport(
    string Format,
    DateTimeOffset ExportedAt,
    BusinessInfo Business,
    CustomerInfo Customer,
    List<VehicleInfo> Vehicles,
    List<WorkOrderInfo> WorkOrders,
    List<AppointmentInfo> Appointments,
    List<PortalInviteInfo> PortalInvites,
    List<SharedRecordInfo> SharedServiceRecords,
    List<AuditInfo> AuditTrail,
    RetentionInfo Retention);

public sealed record BusinessInfo(string Name, string Slug);
public sealed record CustomerInfo(Guid Id, string FirstName, string LastName, string? CompanyName, string Name,
    string? Phone, string? Email, string? Notes, DateTimeOffset CreatedAt, DateTimeOffset? AnonymizedAt,
    string Kind = "Individual", string? TaxNumber = null, string? TaxOffice = null, string? ContactName = null);
public sealed record VehicleInfo(Guid Id, string Plate, string? Vin, string? Make, string? Model, int? ModelYear, DateTimeOffset CreatedAt);
public sealed record WorkOrderInfo(Guid Id, string Number, string Status, DateTimeOffset OpenedAt, DateTimeOffset? CompletedAt,
    DateTimeOffset? DeliveredAt, int? Mileage, string? CustomerComplaint, string? DamageNotes, string? InternalNotes,
    List<WorkOrderLineInfo> Lines, List<DiagnosisInfo> Diagnoses, List<ActivityInfo> Activities,
    List<QualityCheckInfo> QualityChecks, List<StatusChangeInfo> StatusChanges, List<DocumentInfo> Documents);
public sealed record WorkOrderLineInfo(string Type, string Description, decimal Quantity, decimal UnitPrice);
public sealed record DiagnosisInfo(string VehicleArea, string IssueType, string Outcome, string? Note, bool ShareWithOwner, DateTimeOffset CreatedAt);
public sealed record ActivityInfo(string Type, string Summary, string? Note, bool ShareWithOwner, int? DueAtMileage, DateTimeOffset? DueAt, DateTimeOffset CreatedAt);
public sealed record QualityCheckInfo(string Code, string Label, string Result, string? Note, DateTimeOffset? CheckedAt, bool ShareWithOwner);
public sealed record StatusChangeInfo(string? FromStatus, string ToStatus, string? Note, DateTimeOffset CreatedAt);
public sealed record DocumentInfo(Guid Id, string FileName, string ContentType, long SizeBytes, string Category,
    bool SharedWithOwner, DateTimeOffset CreatedAt, string DownloadPath);
public sealed record AppointmentInfo(Guid Id, Guid VehicleId, DateTimeOffset StartsAt, string? Reason, string Status, DateTimeOffset CreatedAt);
public sealed record PortalInviteInfo(Guid Id, string Email, DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, DateTimeOffset? RedeemedAt);
public sealed record SharedRecordInfo(Guid Id, Guid WorkOrderId, string Summary, int? Mileage, DateTimeOffset ServicedAt, bool DocumentsShared);
public sealed record AuditInfo(DateTimeOffset ChangedAt, string EntityType, Guid EntityId, string FieldName,
    string? BeforeValue, string? AfterValue, string Reason);
public sealed record RetentionInfo(string WorkOrdersAndFinance, string Vehicles, string Backups);
