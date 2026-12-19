using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options, TenantScope tenantScope) : DbContext(options)
{
    private Guid? CurrentTenantId => tenantScope.TenantId;
    private Guid? CurrentBranchId => tenantScope.BranchId;

    public DbSet<Business> Businesses => Set<Business>();
    public DbSet<UserAccount> Users => Set<UserAccount>();
    public DbSet<AccountPasswordSecret> AccountPasswordSecrets => Set<AccountPasswordSecret>();
    public DbSet<MfaRecoveryCode> MfaRecoveryCodes => Set<MfaRecoveryCode>();
    public DbSet<Membership> Memberships => Set<Membership>();
    public DbSet<Branch> Branches => Set<Branch>();
    public DbSet<MembershipBranch> MembershipBranches => Set<MembershipBranch>();
    public DbSet<TeamInvite> TeamInvites => Set<TeamInvite>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Vehicle> Vehicles => Set<Vehicle>();
    public DbSet<VehiclePlateHistory> VehiclePlateHistories => Set<VehiclePlateHistory>();
    public DbSet<VehicleOwnership> VehicleOwnerships => Set<VehicleOwnership>();
    public DbSet<PortalInvite> PortalInvites => Set<PortalInvite>();
    public DbSet<CustomerVehicle> CustomerVehicles => Set<CustomerVehicle>();
    public DbSet<WorkOrder> WorkOrders => Set<WorkOrder>();
    public DbSet<WorkOrderLine> WorkOrderLines => Set<WorkOrderLine>();
    public DbSet<WorkOrderTemplate> WorkOrderTemplates => Set<WorkOrderTemplate>();
    public DbSet<WorkOrderTemplateLine> WorkOrderTemplateLines => Set<WorkOrderTemplateLine>();
    public DbSet<WorkOrderQualityCheckItem> WorkOrderQualityCheckItems => Set<WorkOrderQualityCheckItem>();
    public DbSet<WorkOrderDiagnosis> WorkOrderDiagnoses => Set<WorkOrderDiagnosis>();
    public DbSet<WorkOrderActivity> WorkOrderActivities => Set<WorkOrderActivity>();
    public DbSet<VehicleMileageReading> VehicleMileageReadings => Set<VehicleMileageReading>();
    public DbSet<WorkOrderStatusChange> WorkOrderStatusChanges => Set<WorkOrderStatusChange>();
    public DbSet<SharedServiceRecord> SharedServiceRecords => Set<SharedServiceRecord>();
    public DbSet<WorkOrderDocument> WorkOrderDocuments => Set<WorkOrderDocument>();
    public DbSet<HistoryGrant> HistoryGrants => Set<HistoryGrant>();
    public DbSet<Appointment> Appointments => Set<Appointment>();
    public DbSet<InventoryPart> InventoryParts => Set<InventoryPart>();
    public DbSet<Supplier> Suppliers => Set<Supplier>();
    public DbSet<PurchaseOrder> PurchaseOrders => Set<PurchaseOrder>();
    public DbSet<PurchaseOrderLine> PurchaseOrderLines => Set<PurchaseOrderLine>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();
    public DbSet<BranchStock> BranchStocks => Set<BranchStock>();
    public DbSet<BranchPartPrice> BranchPartPrices => Set<BranchPartPrice>();
    public DbSet<LaborService> LaborServices => Set<LaborService>();
    public DbSet<BranchLaborPrice> BranchLaborPrices => Set<BranchLaborPrice>();
    public DbSet<StockTransfer> StockTransfers => Set<StockTransfer>();
    public DbSet<StockTransferLine> StockTransferLines => Set<StockTransferLine>();
    public DbSet<StockReceipt> StockReceipts => Set<StockReceipt>();
    public DbSet<StockReceiptLine> StockReceiptLines => Set<StockReceiptLine>();
    public DbSet<CashEntry> CashEntries => Set<CashEntry>();
    public DbSet<CashDayClosing> CashDayClosings => Set<CashDayClosing>();
    public DbSet<Subscription> Subscriptions => Set<Subscription>();
    public DbSet<ServicePlan> ServicePlans => Set<ServicePlan>();
    public DbSet<Announcement> Announcements => Set<Announcement>();
    public DbSet<TenantFeatureOverride> TenantFeatureOverrides => Set<TenantFeatureOverride>();
    public DbSet<PlatformSetting> PlatformSettings => Set<PlatformSetting>();
    public DbSet<SupportTicket> SupportTickets => Set<SupportTicket>();
    public DbSet<ServiceRating> ServiceRatings => Set<ServiceRating>();
    public DbSet<BillingPeriod> BillingPeriods => Set<BillingPeriod>();
    public DbSet<Invoice> Invoices => Set<Invoice>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<PaymentAttempt> PaymentAttempts => Set<PaymentAttempt>();
    public DbSet<EmailOutbox> EmailOutbox => Set<EmailOutbox>();
    public DbSet<SmsOutbox> SmsOutbox => Set<SmsOutbox>();
    public DbSet<PaymentWebhookEvent> PaymentWebhookEvents => Set<PaymentWebhookEvent>();
    public DbSet<DataImportBatch> DataImportBatches => Set<DataImportBatch>();
    public DbSet<AuditEvent> AuditEvents => Set<AuditEvent>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<UserAccount>().HasIndex(x => x.Email).IsUnique();
        b.Entity<AccountPasswordSecret>().HasIndex(x => x.UserId).IsUnique();
        b.Entity<MfaRecoveryCode>().HasIndex(x => new { x.UserId, x.CodeHash }).IsUnique();
        b.Entity<Business>().HasIndex(x => x.Slug).IsUnique();
        b.Entity<Membership>().HasIndex(x => new { x.TenantId, x.UserId }).IsUnique();
        b.Entity<Branch>().HasIndex(x => new { x.TenantId, x.Name }).IsUnique();
        b.Entity<MembershipBranch>().HasIndex(x => new { x.TenantId, x.UserId, x.BranchId }).IsUnique();
        b.Entity<Customer>().HasIndex(x => new { x.TenantId, x.TaxNumber }).IsUnique().HasFilter("\"TaxNumber\" IS NOT NULL");
        b.Entity<TeamInvite>().HasIndex(x => x.TokenHash).IsUnique();
        b.Entity<Vehicle>().HasIndex(x => x.Vin);
        b.Entity<VehiclePlateHistory>().HasIndex(x => new { x.Plate, x.ValidTo }).IsUnique().HasFilter("\"ValidTo\" IS NULL");
        b.Entity<PortalInvite>().HasIndex(x => x.TokenHash).IsUnique();
        b.Entity<WorkOrder>().HasIndex(x => new { x.TenantId, x.Number }).IsUnique();
        b.Entity<WorkOrder>().HasIndex(x => new { x.TenantId, x.IntakeIdempotencyKey }).IsUnique().HasFilter("\"IntakeIdempotencyKey\" IS NOT NULL");
        b.Entity<ServiceRating>().HasIndex(x => new { x.TenantId, x.WorkOrderId }).IsUnique();
        b.Entity<WorkOrderQualityCheckItem>().HasIndex(x => new { x.TenantId, x.WorkOrderId, x.Code }).IsUnique();
        b.Entity<WorkOrderQualityCheckItem>().HasOne<WorkOrder>().WithMany().HasForeignKey(x => x.WorkOrderId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<WorkOrderDiagnosis>().HasIndex(x => new { x.TenantId, x.WorkOrderId, x.CreatedAt });
        b.Entity<WorkOrderActivity>().HasIndex(x => new { x.TenantId, x.WorkOrderId, x.CreatedAt });
        b.Entity<WorkOrderTemplate>().HasIndex(x => new { x.TenantId, x.Name }).IsUnique();
        b.Entity<WorkOrderTemplateLine>().HasIndex(x => new { x.TenantId, x.TemplateId });
        b.Entity<WorkOrderTemplateLine>().HasOne<WorkOrderTemplate>().WithMany(x => x.Lines).HasForeignKey(x => x.TemplateId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<VehicleMileageReading>().HasIndex(x => new { x.TenantId, x.VehicleId, x.CreatedAt });
        b.Entity<InventoryPart>().HasIndex(x => new { x.TenantId, x.Sku }).IsUnique();
        b.Entity<InventoryPart>().HasIndex(x => new { x.TenantId, x.Barcode }).IsUnique().HasFilter("\"Barcode\" IS NOT NULL");
        b.Entity<Supplier>().HasIndex(x => new { x.TenantId, x.Name }).IsUnique();
        b.Entity<PurchaseOrder>().HasIndex(x => new { x.TenantId, x.Number }).IsUnique();
        b.Entity<PurchaseOrderLine>().HasIndex(x => new { x.TenantId, x.PurchaseOrderId });
        b.Entity<PurchaseOrderLine>().HasOne<PurchaseOrder>().WithMany(x => x.Lines).HasForeignKey(x => x.PurchaseOrderId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<PurchaseOrderLine>().Property(x => x.Quantity).HasPrecision(14, 3);
        b.Entity<PurchaseOrderLine>().Property(x => x.ReceivedQuantity).HasPrecision(14, 3);
        b.Entity<PurchaseOrderLine>().Property(x => x.UnitCost).HasPrecision(14, 2);
        b.Entity<StockMovement>().HasIndex(x => new { x.TenantId, x.WorkOrderLineId }).IsUnique();
        b.Entity<StockMovement>().HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
        b.Entity<BranchStock>().HasIndex(x => new { x.TenantId, x.BranchId, x.PartId }).IsUnique();
        b.Entity<BranchStock>().Property(x => x.QuantityOnHand).HasPrecision(14, 3);
        b.Entity<BranchPartPrice>().HasIndex(x => new { x.TenantId, x.BranchId, x.PartId }).IsUnique();
        b.Entity<BranchPartPrice>().Property(x => x.SalePrice).HasPrecision(14, 2);
        b.Entity<LaborService>().HasIndex(x => new { x.TenantId, x.Name }).IsUnique();
        b.Entity<LaborService>().Property(x => x.DefaultPrice).HasPrecision(14, 2);
        b.Entity<BranchLaborPrice>().HasIndex(x => new { x.TenantId, x.BranchId, x.LaborServiceId }).IsUnique();
        b.Entity<BranchLaborPrice>().Property(x => x.Price).HasPrecision(14, 2);
        b.Entity<StockTransfer>().HasIndex(x => new { x.TenantId, x.Number }).IsUnique();
        b.Entity<StockTransferLine>().HasIndex(x => new { x.TenantId, x.TransferId });
        b.Entity<StockTransferLine>().HasOne<StockTransfer>().WithMany(x => x.Lines).HasForeignKey(x => x.TransferId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<StockTransferLine>().Property(x => x.Quantity).HasPrecision(14, 3);
        b.Entity<StockReceipt>().HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
        b.Entity<StockReceiptLine>().HasIndex(x => new { x.TenantId, x.ReceiptId, x.PartId }).IsUnique();
        b.Entity<StockReceiptLine>().HasOne<StockReceipt>().WithMany().HasForeignKey(x => x.ReceiptId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<StockReceiptLine>().HasOne<InventoryPart>().WithMany().HasForeignKey(x => x.PartId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<BillingPeriod>().HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
        b.Entity<Invoice>().HasIndex(x => x.Number).IsUnique();
        b.Entity<Payment>().HasIndex(x => x.IdempotencyKey).IsUnique();
        b.Entity<Payment>().HasIndex(x => new { x.TenantId, x.InvoiceId }).IsUnique();
        b.Entity<PaymentAttempt>().HasIndex(x => new { x.TenantId, x.PaymentId, x.AttemptNumber }).IsUnique();
        b.Entity<EmailOutbox>().HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
        b.Entity<SmsOutbox>().HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
        b.Entity<PaymentWebhookEvent>().HasIndex(x => x.EventId).IsUnique();
        b.Entity<HistoryGrant>().HasIndex(x => new { x.VehicleId, x.OwnerUserId, x.ShopTenantId });
        b.Entity<WorkOrderDocument>().HasIndex(x => new { x.TenantId, x.WorkOrderId, x.CreatedAt });
        b.Entity<DataImportBatch>().HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
        b.Entity<DataImportBatch>().HasIndex(x => new { x.TenantId, x.CreatedAt });

        foreach (var type in b.Model.GetEntityTypes())
        {
            if (typeof(ITenantEntity).IsAssignableFrom(type.ClrType))
            {
                var method = typeof(AppDbContext).GetMethod(nameof(ApplyTenantFilter), System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)!
                    .MakeGenericMethod(type.ClrType);
                method.Invoke(this, [b]);
            }
            if (typeof(IBranchScoped).IsAssignableFrom(type.ClrType))
            {
                var method = typeof(AppDbContext).GetMethod(nameof(ApplyBranchFilter), System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)!
                    .MakeGenericMethod(type.ClrType);
                method.Invoke(this, [b]);
            }
        }

        b.Entity<WorkOrder>().Property(x => x.Status).HasConversion<string>();
        b.Entity<WorkOrderLine>().Property(x => x.Type).HasConversion<string>();
        b.Entity<Subscription>().Property(x => x.Status).HasConversion<string>();
        b.Entity<Invoice>().Property(x => x.Status).HasConversion<string>();
        b.Entity<Payment>().Property(x => x.Status).HasConversion<string>();
        b.Entity<WorkOrderLine>().Property(x => x.Quantity).HasPrecision(14, 3);
        b.Entity<WorkOrderLine>().Property(x => x.UnitPrice).HasPrecision(14, 2);
        b.Entity<WorkOrderTemplateLine>().Property(x => x.Type).HasConversion<string>();
        b.Entity<WorkOrderTemplateLine>().Property(x => x.Quantity).HasPrecision(14, 3);
        b.Entity<WorkOrderTemplateLine>().Property(x => x.UnitPrice).HasPrecision(14, 2);
        b.Entity<InventoryPart>().Property(x => x.QuantityOnHand).HasPrecision(14, 3);
        b.Entity<InventoryPart>().Property(x => x.CostPrice).HasPrecision(14, 2);
        b.Entity<InventoryPart>().Property(x => x.SalePrice).HasPrecision(14, 2);
        b.Entity<StockMovement>().Property(x => x.QuantityDelta).HasPrecision(14, 3);
        b.Entity<StockReceiptLine>().Property(x => x.Quantity).HasPrecision(14, 3);
        b.Entity<CashEntry>().Property(x => x.Amount).HasPrecision(14, 2);
        b.Entity<CashEntry>().HasIndex(x => new { x.TenantId, x.SourceKey }).IsUnique().HasFilter("\"SourceKey\" IS NOT NULL");
        b.Entity<CashDayClosing>().HasIndex(x => new { x.TenantId, x.BranchId, x.ClosingDate }).IsUnique();
        b.Entity<CashDayClosing>().Property(x => x.ExpectedCash).HasPrecision(14, 2);
        b.Entity<CashDayClosing>().Property(x => x.ExpectedCard).HasPrecision(14, 2);
        b.Entity<CashDayClosing>().Property(x => x.ExpectedTransfer).HasPrecision(14, 2);
        b.Entity<CashDayClosing>().Property(x => x.ExpectedOther).HasPrecision(14, 2);
        b.Entity<CashDayClosing>().Property(x => x.ExpectedUnspecified).HasPrecision(14, 2);
        b.Entity<CashDayClosing>().Property(x => x.CountedCash).HasPrecision(14, 2);
        b.Entity<CashDayClosing>().Property(x => x.Difference).HasPrecision(14, 2);
        b.Entity<WorkOrderActivity>().Property(x => x.Quantity).HasPrecision(14, 3);
        b.Entity<Subscription>().Property(x => x.BaseMonthlyPrice).HasPrecision(14, 2);
        b.Entity<Subscription>().Property(x => x.MonthlyPrice).HasPrecision(14, 2);
        b.Entity<ServicePlan>().HasIndex(x => x.Code).IsUnique();
        b.Entity<TenantFeatureOverride>().HasIndex(x => new { x.TenantId, x.FeatureCode }).IsUnique();
        b.Entity<PlatformSetting>().HasKey(x => x.Key);
        b.Entity<ServicePlan>().Property(x => x.MonthlyPrice).HasPrecision(14, 2);
        b.Entity<ServicePlan>().Property(x => x.YearlyPrice).HasPrecision(14, 2);
        b.Entity<Subscription>().Property(x => x.PendingBaseMonthlyPrice).HasPrecision(14, 2);
        b.Entity<Subscription>().Property(x => x.PendingMonthlyPrice).HasPrecision(14, 2);
        b.Entity<BillingPeriod>().Property(x => x.Amount).HasPrecision(14, 2);
        b.Entity<Invoice>().Property(x => x.Amount).HasPrecision(14, 2);
        b.Entity<Payment>().Property(x => x.Amount).HasPrecision(14, 2);
        base.OnModelCreating(b);
    }

    private void ApplyTenantFilter<TEntity>(ModelBuilder builder) where TEntity : class, ITenantEntity =>
        builder.Entity<TEntity>().HasQueryFilter("Tenant", entity => CurrentTenantId != null && entity.TenantId == CurrentTenantId);

    /// <summary>Second, named filter: a selected branch hides other branches' rows.</summary>
    private void ApplyBranchFilter<TEntity>(ModelBuilder builder) where TEntity : class, IBranchScoped =>
        builder.Entity<TEntity>().HasQueryFilter("Branch", entity => CurrentBranchId == null || entity.BranchId == CurrentBranchId);

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        StampTenantEntities();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        StampTenantEntities();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void StampTenantEntities()
    {
        foreach (var entry in ChangeTracker.Entries<ITenantEntity>().Where(x => x.State == EntityState.Added))
        {
            if (entry.Entity.TenantId == Guid.Empty && tenantScope.TenantId is Guid current)
                entry.Entity.TenantId = current;
            if (tenantScope.TenantId is Guid active && entry.Entity.TenantId != active && entry.Entity is not Membership)
                throw new InvalidOperationException("Tenant scope mismatch while saving data.");
            if (entry.Entity is TenantEntity tracked)
                tracked.CreatedByUserId ??= tenantScope.UserId;
            if (entry.Entity is IBranchScoped branchScoped && branchScoped.BranchId == Guid.Empty)
            {
                var branch = tenantScope.BranchId ?? tenantScope.DefaultBranchId;
                if (branch is Guid branchId) branchScoped.BranchId = branchId;
                else throw new InvalidOperationException("Branch scope is required while saving branch-scoped data.");
            }
        }
    }
}
