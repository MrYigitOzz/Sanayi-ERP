using System.ComponentModel.DataAnnotations.Schema;

namespace SanayiOtoServis.Api.Domain;

public interface ITenantEntity { Guid TenantId { get; set; } }

/// <summary>Entities that belong to one branch of a business.</summary>
public interface IBranchScoped { Guid BranchId { get; set; } }

public abstract class TenantEntity : ITenantEntity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid? CreatedByUserId { get; set; }
}

public sealed class Business
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string Slug { get; set; } = "";
    public string City { get; set; } = "";
    public string District { get; set; } = "";
    public string AddressLine { get; set; } = "";
    public string? PostalCode { get; set; }
    public string? Phone { get; set; }
    public string TimeZone { get; set; } = "Europe/Istanbul";
    public string AppointmentOpenTime { get; set; } = "09:00";
    public string AppointmentCloseTime { get; set; } = "18:00";
    public int AppointmentSlotMinutes { get; set; } = 30;
    public int AppointmentCapacityPerSlot { get; set; } = 2;
    public string AppointmentWorkingDays { get; set; } = "1,2,3,4,5,6";
    /// <summary>Per-tenant reminder policy used by the maintenance and appointment workers.</summary>
    public int MaintenanceReminderLeadDays { get; set; } = 7;
    public int MaintenanceReminderLeadKm { get; set; } = 500;
    public int AppointmentReminderHours { get; set; } = 24;
    public bool MaintenanceReminderEmail { get; set; } = true;
    public bool MaintenanceReminderSms { get; set; } = true;
    public bool AppointmentReminderEmail { get; set; } = true;
    public bool AppointmentReminderSms { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    /// <summary>Platform lifecycle: Active, Suspended (read-only) or Closed (no access).</summary>
    public string Status { get; set; } = "Active";
    /// <summary>Purchase orders at or above this amount need Owner approval. 0 disables the rule.</summary>
    public decimal PurchaseApprovalLimit { get; set; }
}

public sealed class UserAccount
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    public bool IsPlatformOwner { get; set; }
    public string SessionStamp { get; set; } = Guid.NewGuid().ToString("N");
    public bool MfaEnabled { get; set; }
    public string? TotpSecretProtected { get; set; }
    public long? LastTotpStep { get; set; }
    public DateTimeOffset? MfaEnabledAt { get; set; }
    /// <summary>Pending sign-in e-mail change; only applied after the code sent to the new address is confirmed.</summary>
    public string? PendingEmail { get; set; }
    public string? EmailChangeCodeHash { get; set; }
    public DateTimeOffset? EmailChangeExpiresAt { get; set; }
    public int FailedLoginCount { get; set; }
    public DateTimeOffset? LockoutEnd { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    [NotMapped]
    public string DisplayName => $"{FirstName} {LastName}".Trim();
}

public sealed class AccountPasswordSecret
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public string ProtectedPassword { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid? CreatedByUserId { get; set; }
    public Guid? UpdatedByUserId { get; set; }
}

public sealed class MfaRecoveryCode
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public string CodeHash { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? UsedAt { get; set; }
}

public sealed class Membership : TenantEntity
{
    public Guid UserId { get; set; }
    public string Role { get; set; } = "Owner";
    public string? JobTitle { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>A physical location of the business. Every business starts with a "Merkez" branch.</summary>
public sealed class Branch : TenantEntity
{
    public string Name { get; set; } = "";
    public string? City { get; set; }
    public string? District { get; set; }
    public string? AddressLine { get; set; }
    public string? Phone { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>Which branches a team member may work in. No rows means unrestricted (legacy default).</summary>
public sealed class MembershipBranch : TenantEntity
{
    public Guid UserId { get; set; }
    public Guid BranchId { get; set; }
}

public sealed class TeamInvite : TenantEntity
{
    public string Email { get; set; } = "";
    public string Role { get; set; } = "Advisor";
    public string? JobTitle { get; set; }
    public string TokenHash { get; set; } = "";
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? RedeemedAt { get; set; }
}

public sealed class Customer : TenantEntity
{
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    public string? CompanyName { get; set; }
    /// <summary>Individual or Company (fleet/corporate customer).</summary>
    public string Kind { get; set; } = "Individual";
    public string? TaxNumber { get; set; }
    public string? TaxOffice { get; set; }
    /// <summary>Authorised person at a company customer.</summary>
    public string? ContactName { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Notes { get; set; }
    /// <summary>Owner opt-in for maintenance/appointment reminders. The shop can also edit this.</summary>
    public bool NotifyEmail { get; set; } = true;
    public bool NotifySms { get; set; } = true;
    public DateTimeOffset? AnonymizedAt { get; set; }

    [NotMapped]
    public string Name => string.IsNullOrWhiteSpace(CompanyName) ? $"{FirstName} {LastName}".Trim() : CompanyName!;
}

public sealed class Vehicle
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Plate { get; set; } = "";
    public string? Vin { get; set; }
    public string? Make { get; set; }
    public string? Model { get; set; }
    public int? ModelYear { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class VehiclePlateHistory
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid VehicleId { get; set; }
    public string Plate { get; set; } = "";
    public DateTimeOffset ValidFrom { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ValidTo { get; set; }
    public Guid? ChangedByUserId { get; set; }
}

public sealed class VehicleOwnership
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid VehicleId { get; set; }
    public Guid UserId { get; set; }
    public DateTimeOffset ValidFrom { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ValidTo { get; set; }
    public string VerificationSource { get; set; } = "ShopInvite";
    /// <summary>Owner-chosen alias for the vehicle, shown only in their portal.</summary>
    public string? Nickname { get; set; }
}

public sealed class PortalInvite : TenantEntity
{
    public Guid CustomerId { get; set; }
    public Guid VehicleId { get; set; }
    public string Email { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? RedeemedAt { get; set; }
}

public sealed class CustomerVehicle : TenantEntity
{
    public Guid CustomerId { get; set; }
    public Guid VehicleId { get; set; }
}

public enum WorkOrderStatus { Received, Diagnosis, AwaitingApproval, Approved, InProgress, QualityCheck, Completed, Delivered, Cancelled }
public enum WorkLineType { Labor, Part }

public sealed class WorkOrder : TenantEntity, IBranchScoped
{
    public Guid BranchId { get; set; }
    public string Number { get; set; } = "";
    public string? IntakeIdempotencyKey { get; set; }
    public string? IntakePayloadHash { get; set; }
    public Guid CustomerId { get; set; }
    public Guid VehicleId { get; set; }
    public Guid? AssignedUserId { get; set; }
    public int? Mileage { get; set; }
    public string? CustomerComplaint { get; set; }
    public string? DamageNotes { get; set; }
    public string? InternalNotes { get; set; }
    public WorkOrderStatus Status { get; set; } = WorkOrderStatus.Received;
    public DateTimeOffset OpenedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CompletedAt { get; set; }
    public DateTimeOffset? DeliveredAt { get; set; }
    /// <summary>Warranty agreed at delivery: duration in months, mileage limit and the computed end date.</summary>
    public int? WarrantyMonths { get; set; }
    public int? WarrantyKmLimit { get; set; }
    public int? WarrantyStartMileage { get; set; }
    public DateTimeOffset? WarrantyEndsAt { get; set; }
    public List<WorkOrderLine> Lines { get; set; } = [];
}

public sealed class WorkOrderQualityCheckItem : TenantEntity
{
    public Guid WorkOrderId { get; set; }
    public string Code { get; set; } = "";
    public string Label { get; set; } = "";
    public string Result { get; set; } = "Pending";
    public string? Note { get; set; }
    public Guid? CheckedByUserId { get; set; }
    public DateTimeOffset? CheckedAt { get; set; }
    public bool ShareWithOwner { get; set; }
}

public sealed class WorkOrderDiagnosis : TenantEntity
{
    public Guid WorkOrderId { get; set; }
    public string VehicleArea { get; set; } = "";
    public string IssueType { get; set; } = "";
    public string Outcome { get; set; } = "Found";
    public string? Note { get; set; }
    public bool ShareWithOwner { get; set; }
}

public sealed class WorkOrderActivity : TenantEntity
{
    public Guid WorkOrderId { get; set; }
    public string Type { get; set; } = "WorkPerformed";
    public string Summary { get; set; } = "";
    public string? Note { get; set; }
    public bool ShareWithOwner { get; set; }
    public int? DueAtMileage { get; set; }
    public DateTimeOffset? DueAt { get; set; }
    public Guid? PartId { get; set; }
    public decimal Quantity { get; set; } = 1;
    /// <summary>When the customer reminder e-mail for this follow-up was queued. Null means not reminded yet.</summary>
    public DateTimeOffset? ReminderQueuedAt { get; set; }
}

public sealed class VehicleMileageReading : TenantEntity
{
    public Guid VehicleId { get; set; }
    public Guid WorkOrderId { get; set; }
    public int Mileage { get; set; }
    public bool IsManagerOverride { get; set; }
    public string? OverrideReason { get; set; }
}

public sealed class WorkOrderLine : TenantEntity
{
    public Guid WorkOrderId { get; set; }
    public WorkLineType Type { get; set; }
    public string Description { get; set; } = "";
    public decimal Quantity { get; set; } = 1;
    public decimal UnitPrice { get; set; }
    public Guid? PartId { get; set; }
    public bool StockDeducted { get; set; }
}

public sealed class WorkOrderStatusChange : TenantEntity
{
    public Guid WorkOrderId { get; set; }
    public WorkOrderStatus? FromStatus { get; set; }
    public WorkOrderStatus ToStatus { get; set; }
    public string? Note { get; set; }
}

/// <summary>
/// A reusable package of labour and part lines (for example an oil change or timing belt job)
/// that can be applied to a work order in one step.
/// </summary>
public sealed class WorkOrderTemplate : TenantEntity
{
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public List<WorkOrderTemplateLine> Lines { get; set; } = [];
}

public sealed class WorkOrderTemplateLine : TenantEntity
{
    public Guid TemplateId { get; set; }
    public WorkLineType Type { get; set; }
    public string Description { get; set; } = "";
    public decimal Quantity { get; set; } = 1;
    public decimal UnitPrice { get; set; }
    public Guid? PartId { get; set; }
    /// <summary>When set, applying the template uses the branch price of this labor service.</summary>
    public Guid? LaborServiceId { get; set; }
}

public sealed class SharedServiceRecord : TenantEntity
{
    public Guid VehicleId { get; set; }
    public Guid WorkOrderId { get; set; }
    public string Summary { get; set; } = "";
    public int? Mileage { get; set; }
    public DateTimeOffset ServicedAt { get; set; } = DateTimeOffset.UtcNow;
    public bool DocumentsShared { get; set; }
}

public sealed class WorkOrderDocument : TenantEntity
{
    public Guid WorkOrderId { get; set; }
    public string StorageKey { get; set; } = "";
    public string FileName { get; set; } = "";
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public string Category { get; set; } = "Other";
    public bool SharedWithOwner { get; set; }
}

public sealed class HistoryGrant
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid VehicleId { get; set; }
    public Guid OwnerUserId { get; set; }
    public Guid ShopTenantId { get; set; }
    public DateTimeOffset GrantedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
    public bool IncludeDocuments { get; set; }
}

public sealed class Appointment : TenantEntity, IBranchScoped
{
    public Guid BranchId { get; set; }
    public Guid CustomerId { get; set; }
    public Guid VehicleId { get; set; }
    public DateTimeOffset StartsAt { get; set; }
    public string? Reason { get; set; }
    public string Status { get; set; } = "Scheduled";
    /// <summary>Set when the appointment is accepted and turned into a work order.</summary>
    public Guid? WorkOrderId { get; set; }
}

public sealed class InventoryPart : TenantEntity
{
    public string Sku { get; set; } = "";
    public string? Barcode { get; set; }
    public string Name { get; set; } = "";
    public string? Size { get; set; }
    public string? Unit { get; set; }
    public int? UnitsPerPackage { get; set; }
    public decimal QuantityOnHand { get; set; }
    public decimal ReorderLevel { get; set; }
    public decimal CostPrice { get; set; }
    public decimal SalePrice { get; set; }
    public Guid? SupplierId { get; set; }
}

/// <summary>Directory of parts suppliers used for reorder suggestions and stock receipts.</summary>
public sealed class Supplier : TenantEntity
{
    public string Name { get; set; } = "";
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Notes { get; set; }
}

/// <summary>
/// A tracked order to a supplier. Receiving it feeds the same stock movement and receipt
/// tables as a manual goods receipt, so warehouse history stays in one place.
/// </summary>
public sealed class PurchaseOrder : TenantEntity, IBranchScoped
{
    public Guid BranchId { get; set; }
    public string Number { get; set; } = "";
    public Guid? SupplierId { get; set; }
    public string Status { get; set; } = "Ordered";
    public DateOnly? ExpectedOn { get; set; }
    public string? Note { get; set; }
    public DateTimeOffset? OrderedAt { get; set; }
    public DateTimeOffset? ReceivedAt { get; set; }
    public List<PurchaseOrderLine> Lines { get; set; } = [];
}

public sealed class PurchaseOrderLine : TenantEntity
{
    public Guid PurchaseOrderId { get; set; }
    public Guid PartId { get; set; }
    public decimal Quantity { get; set; }
    public decimal ReceivedQuantity { get; set; }
    public decimal UnitCost { get; set; }
}

/// <summary>
/// Per-branch stock of a catalog part. InventoryPart.QuantityOnHand stays as the
/// tenant-wide total so existing availability checks keep working.
/// </summary>
public sealed class BranchStock : TenantEntity
{
    public Guid BranchId { get; set; }
    public Guid PartId { get; set; }
    public decimal QuantityOnHand { get; set; }
}

/// <summary>Optional per-branch sale price for a part; falls back to InventoryPart.SalePrice.</summary>
public sealed class BranchPartPrice : TenantEntity
{
    public Guid BranchId { get; set; }
    public Guid PartId { get; set; }
    public decimal SalePrice { get; set; }
}

/// <summary>Catalog of labor services used by work order lines.</summary>
public sealed class LaborService : TenantEntity
{
    public string Name { get; set; } = "";
    public decimal DefaultPrice { get; set; }
    public string? Note { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>Optional per-branch labor price; falls back to LaborService.DefaultPrice.</summary>
public sealed class BranchLaborPrice : TenantEntity
{
    public Guid BranchId { get; set; }
    public Guid LaborServiceId { get; set; }
    public decimal Price { get; set; }
}

/// <summary>Stock moved between branches; source is deducted on send, target added on receive.</summary>
public sealed class StockTransfer : TenantEntity
{
    public string Number { get; set; } = "";
    public Guid FromBranchId { get; set; }
    public Guid ToBranchId { get; set; }
    public string Status { get; set; } = "Sent";
    public string? Note { get; set; }
    public DateTimeOffset? ReceivedAt { get; set; }
    public List<StockTransferLine> Lines { get; set; } = [];
}

public sealed class StockTransferLine : TenantEntity
{
    public Guid TransferId { get; set; }
    public Guid PartId { get; set; }
    public decimal Quantity { get; set; }
}

public sealed class StockMovement : TenantEntity
{
    public Guid PartId { get; set; }
    public Guid? WorkOrderId { get; set; }
    public Guid? WorkOrderLineId { get; set; }
    public decimal QuantityDelta { get; set; }
    public string Reason { get; set; } = "";
    public string? IdempotencyKey { get; set; }
}

public sealed class StockReceipt : TenantEntity
{
    public string IdempotencyKey { get; set; } = "";
    public string PayloadHash { get; set; } = "";
    public string? SupplierName { get; set; }
    public string? Reference { get; set; }
}

public sealed class StockReceiptLine : TenantEntity
{
    public Guid ReceiptId { get; set; }
    public Guid PartId { get; set; }
    public decimal Quantity { get; set; }
}

public sealed class CashEntry : TenantEntity, IBranchScoped
{
    public Guid BranchId { get; set; }
    public string Type { get; set; } = "Income";
    public string Category { get; set; } = "";
    public string Description { get; set; } = "";
    public decimal Amount { get; set; }
    public DateOnly EntryDate { get; set; } = DateOnly.FromDateTime(DateTimeOffset.UtcNow.UtcDateTime);
    public Guid? WorkOrderId { get; set; }
    public string? SourceKey { get; set; }
    /// <summary>Cash, Card, Transfer or Other. Null on rows created before methods were tracked.</summary>
    public string? PaymentMethod { get; set; }
}

/// <summary>
/// End-of-day cash count. Expected amounts are a snapshot so later corrections or backdated
/// entries cannot silently change a closed day.
/// </summary>
public sealed class CashDayClosing : TenantEntity, IBranchScoped
{
    public Guid BranchId { get; set; }
    public DateOnly ClosingDate { get; set; }
    public decimal ExpectedCash { get; set; }
    public decimal ExpectedCard { get; set; }
    public decimal ExpectedTransfer { get; set; }
    public decimal ExpectedOther { get; set; }
    public decimal ExpectedUnspecified { get; set; }
    public decimal CountedCash { get; set; }
    public decimal Difference { get; set; }
    public string? Note { get; set; }
    public DateTimeOffset ClosedAt { get; set; } = DateTimeOffset.UtcNow;
}

public enum SubscriptionStatus { Trial, Active, PastDue, ReadOnly, Cancelled }
public enum InvoiceStatus { Draft, Open, Paid, Void, Uncollectible }
public enum PaymentStatus { Pending, Succeeded, Failed, Refunded }

/// <summary>
/// Editable subscription plan catalog. Seeded from the built-in defaults on first run and
/// loaded into <see cref="Features.SubscriptionPlans"/> at startup so gating and billing use
/// the same snapshot.
/// </summary>
public sealed class ServicePlan
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public decimal MonthlyPrice { get; set; }
    public decimal YearlyPrice { get; set; }
    public string Currency { get; set; } = "TRY";
    public string Description { get; set; } = "";
    public string FeaturesCsv { get; set; } = "";
    public int? MaxUsers { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>
/// In-app announcement shown to shops. TenantId null means every business;
/// otherwise only that business sees it. Platform-level, so it is not tenant filtered.
/// </summary>
/// <summary>Post-delivery rating left by the vehicle owner in the portal.</summary>
public sealed class ServiceRating : TenantEntity
{
    public Guid WorkOrderId { get; set; }
    public Guid CustomerId { get; set; }
    public int Score { get; set; }
    public string? Comment { get; set; }
}

public sealed class Announcement
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public string Level { get; set; } = "Info";
    public bool IsActive { get; set; } = true;
    public DateTimeOffset StartsAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? EndsAt { get; set; }
    public Guid? TenantId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid? CreatedByUserId { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>Platform override for one plan feature of a tenant; no row means "follow the plan".</summary>
public sealed class TenantFeatureOverride : TenantEntity
{
    public string FeatureCode { get; set; } = "";
    public bool IsEnabled { get; set; }
    public string? Note { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>Key/value platform configuration (currently maintenance mode).</summary>
public sealed class PlatformSetting
{
    public string Key { get; set; } = "";
    public string Value { get; set; } = "";
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid? UpdatedByUserId { get; set; }
}

/// <summary>A support request from a shop to the platform team. Priority comes from the plan.</summary>
public sealed class SupportTicket : TenantEntity
{
    public string Subject { get; set; } = "";
    public string Message { get; set; } = "";
    public string Status { get; set; } = "Open";
    public string Priority { get; set; } = "Normal";
    public string? Response { get; set; }
    public DateTimeOffset? RespondedAt { get; set; }
    public Guid? RespondedByUserId { get; set; }
    public DateTimeOffset? ResolvedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class Subscription : TenantEntity
{
    public string PlanCode { get; set; } = "starter";
    public string BillingCycle { get; set; } = "Monthly";
    public decimal BaseMonthlyPrice { get; set; }
    public decimal MonthlyPrice { get; set; }
    public string Currency { get; set; } = "TRY";
    public SubscriptionStatus Status { get; set; } = SubscriptionStatus.Trial;
    public DateTimeOffset TrialStartsAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset TrialEndsAt { get; set; } = DateTimeOffset.UtcNow.AddDays(30);
    public DateTimeOffset? CancelledAt { get; set; }

    // Downgrades and billing-cycle changes are deferred to the end of the current
    // service period so the invoice for that period keeps the purchased plan/price.
    public string? PendingPlanCode { get; set; }
    public string? PendingBillingCycle { get; set; }
    public decimal? PendingBaseMonthlyPrice { get; set; }
    public decimal? PendingMonthlyPrice { get; set; }
    public DateOnly? PendingEffectiveOn { get; set; }
}

public sealed class BillingPeriod : TenantEntity
{
    public Guid SubscriptionId { get; set; }
    public DateOnly StartsOn { get; set; }
    public DateOnly EndsOn { get; set; }
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "TRY";
    public string IdempotencyKey { get; set; } = "";
}

public sealed class Invoice : TenantEntity
{
    public Guid SubscriptionId { get; set; }
    public Guid BillingPeriodId { get; set; }
    public string PlanCode { get; set; } = "starter";
    public string Number { get; set; } = "";
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "TRY";
    public InvoiceStatus Status { get; set; } = InvoiceStatus.Open;
    public DateTimeOffset IssuedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset DueAt { get; set; }
}

public sealed class Payment : TenantEntity
{
    public Guid InvoiceId { get; set; }
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "TRY";
    public PaymentStatus Status { get; set; } = PaymentStatus.Pending;
    public string? ProviderReference { get; set; }
    public string IdempotencyKey { get; set; } = "";
    public DateTimeOffset? PaidAt { get; set; }
}

public sealed class PaymentAttempt : TenantEntity
{
    public Guid PaymentId { get; set; }
    public int AttemptNumber { get; set; }
    public string Status { get; set; } = "PendingProviderSetup";
    public string? ProviderReference { get; set; }
    public string? CheckoutUrl { get; set; }
    public DateTimeOffset AttemptedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class EmailOutbox : TenantEntity
{
    public string To { get; set; } = "";
    public string Subject { get; set; } = "";
    public string Body { get; set; } = "";
    public string IdempotencyKey { get; set; } = "";
    public string Status { get; set; } = "Queued";
    public DateTimeOffset? SentAt { get; set; }
    public int Attempts { get; set; }
    public string? LastError { get; set; }
    public DateTimeOffset? NextAttemptAt { get; set; }
}

/// <summary>
/// Queued SMS messages. Delivery is handled by <see cref="Features.SmsOutboxWorker"/> through the
/// configured provider webhook; without a webhook the rows wait here, exactly like e-mail.
/// </summary>
public sealed class SmsOutbox : TenantEntity
{
    public string To { get; set; } = "";
    public string Body { get; set; } = "";
    public string IdempotencyKey { get; set; } = "";
    public string Status { get; set; } = "Queued";
    public DateTimeOffset? SentAt { get; set; }
    public int Attempts { get; set; }
    public string? LastError { get; set; }
    public DateTimeOffset? NextAttemptAt { get; set; }
}

public sealed class PaymentWebhookEvent
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string EventId { get; set; } = "";
    public Guid PaymentId { get; set; }
    public DateTimeOffset ReceivedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>
/// One completed bulk import. The batch is tenant-scoped and keeps only aggregate
/// counters plus the first errors, so the audit trail does not duplicate imported
/// customer or vehicle data.
/// </summary>
public sealed class DataImportBatch : TenantEntity
{
    public string Kind { get; set; } = "";
    public string FileName { get; set; } = "";
    public string IdempotencyKey { get; set; } = "";
    public int TotalRows { get; set; }
    public int CreatedCount { get; set; }
    public int LinkedCount { get; set; }
    public int SkippedCount { get; set; }
    public int FailedCount { get; set; }
    public string? ErrorsJson { get; set; }
}

public sealed class AuditEvent
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid? TenantId { get; set; }
    public Guid? UserId { get; set; }
    public string EntityType { get; set; } = "";
    public Guid EntityId { get; set; }
    public string FieldName { get; set; } = "";
    public string? BeforeValue { get; set; }
    public string? AfterValue { get; set; }
    public string Reason { get; set; } = "";
    public DateTimeOffset ChangedAt { get; set; } = DateTimeOffset.UtcNow;
}
