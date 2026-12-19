using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;
using SanayiOtoServis.Api.Features;

namespace SanayiOtoServis.Tests;

public sealed class CustomerPrivacyTests
{
    private static AppDbContext CreateContext(string databaseName, Guid? tenantId, Guid? userId = null)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(databaseName)
            .Options;
        return new AppDbContext(options, new TenantScope { TenantId = tenantId, UserId = userId, BranchId = tenantId });
    }

    private sealed record SeedIds(
        Guid TenantA, Guid TenantB, Guid UserA, Guid CustomerA, Guid VehicleA, Guid WorkOrderA,
        Guid DocumentA, Guid AppointmentA, Guid CashA, Guid OwnershipA, Guid HistoryGrantA, Guid EmailA);

    private static async Task<SeedIds> SeedAsync(string databaseName)
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var userA = Guid.NewGuid();
        var customerA = Guid.NewGuid();
        var customerB = Guid.NewGuid();
        var vehicleA = Guid.NewGuid();
        var workOrderA = Guid.NewGuid();
        var workOrderB = Guid.NewGuid();
        var documentA = Guid.NewGuid();
        var appointmentA = Guid.NewGuid();
        var cashA = Guid.NewGuid();
        var ownershipA = Guid.NewGuid();
        var historyGrantA = Guid.NewGuid();
        var emailA = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;

        await using (var db = CreateContext(databaseName, tenantA, userA))
        {
            db.Businesses.Add(new Business { Id = tenantA, Name = "Öz Oto Servis", Slug = "oz-oto" });
            db.Customers.Add(new Customer
            {
                Id = customerA,
                FirstName = "Ayşe",
                LastName = "Yılmaz",
                Phone = "0532 111 22 33",
                Email = "ayse.yilmaz@example.com",
                Notes = "Ayşe Hanım kapıda teslim alacak."
            });
            db.Vehicles.Add(new Vehicle { Id = vehicleA, Plate = "34 TEST 01", Vin = "VIN123456789", Make = "Renault", Model = "Clio", ModelYear = 2020 });
            db.CustomerVehicles.Add(new CustomerVehicle { CustomerId = customerA, VehicleId = vehicleA });
            db.WorkOrders.Add(new WorkOrder
            {
                Id = workOrderA,
                Number = "A-1001",
                CustomerId = customerA,
                VehicleId = vehicleA,
                Mileage = 120000,
                CustomerComplaint = "Ayşe Yılmaz aradı, 0532 111 22 33 numarasından dönüş istedi.",
                DamageNotes = "Sol kapı hasarı.",
                InternalNotes = "Ayşe Hanım'a fiyat bilgisi verildi."
            });
            db.WorkOrderLines.Add(new WorkOrderLine
            {
                WorkOrderId = workOrderA,
                Type = WorkLineType.Labor,
                Description = "Ayşe Yılmaz için yağ değişimi",
                Quantity = 1,
                UnitPrice = 1500
            });
            db.WorkOrderDiagnoses.Add(new WorkOrderDiagnosis
            {
                WorkOrderId = workOrderA,
                VehicleArea = "Motor",
                IssueType = "Bakım",
                Outcome = "Found",
                Note = "Ayşe Yılmaz'a yağ kaçağı anlatıldı."
            });
            db.WorkOrderActivities.Add(new WorkOrderActivity
            {
                WorkOrderId = workOrderA,
                Type = "WorkPerformed",
                Summary = "Ayşe Yılmaz - yağ değişimi yapıldı.",
                Note = "0532 111 22 33 numarasına bilgi verildi."
            });
            db.WorkOrderQualityCheckItems.Add(new WorkOrderQualityCheckItem
            {
                WorkOrderId = workOrderA,
                Code = "leaks",
                Label = "Sıvı ve yağ kaçağı kontrolü",
                Result = "Passed",
                Note = "Ayşe Yılmaz teslim öncesi kontrol edildi."
            });
            db.WorkOrderStatusChanges.Add(new WorkOrderStatusChange
            {
                WorkOrderId = workOrderA,
                ToStatus = WorkOrderStatus.Diagnosis,
                Note = "Ayşe Hanım onayı sonrası tespit."
            });
            db.WorkOrderDocuments.Add(new WorkOrderDocument
            {
                Id = documentA,
                WorkOrderId = workOrderA,
                StorageKey = "abc123storagekey",
                FileName = "Ayse-Yilmaz-servis.pdf",
                ContentType = "application/pdf",
                SizeBytes = 1024,
                Category = "Report",
                SharedWithOwner = true
            });
            db.Appointments.Add(new Appointment
            {
                Id = appointmentA,
                CustomerId = customerA,
                VehicleId = vehicleA,
                StartsAt = now.AddDays(5),
                Reason = "Ayşe Yılmaz muayenesi",
                Status = "Scheduled"
            });
            db.PortalInvites.Add(new PortalInvite
            {
                CustomerId = customerA,
                VehicleId = vehicleA,
                Email = "ayse.yilmaz@example.com",
                TokenHash = "token-hash-secret",
                ExpiresAt = now.AddDays(7)
            });
            db.SharedServiceRecords.Add(new SharedServiceRecord
            {
                VehicleId = vehicleA,
                WorkOrderId = workOrderA,
                Summary = "Ayşe Yılmaz - yağ değişimi",
                Mileage = 120000,
                ServicedAt = now
            });
            db.CashEntries.Add(new CashEntry
            {
                Id = cashA,
                Type = "Income",
                Category = "Servis",
                Description = "Ayşe Yılmaz tahsilatı",
                Amount = 1500,
                WorkOrderId = workOrderA,
                SourceKey = "wo-A-1001"
            });
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = tenantA,
                UserId = userA,
                EntityType = "Customer",
                EntityId = customerA,
                FieldName = "Contact",
                BeforeValue = "Ayşe Yılmaz|0532 111 22 33|ayse.yilmaz@example.com",
                AfterValue = "Ayşe Yılmaz|0532 111 22 33|ayse.yilmaz@example.com",
                Reason = "İletişim güncellendi."
            });
            db.EmailOutbox.Add(new EmailOutbox
            {
                Id = emailA,
                To = "ayse.yilmaz@example.com",
                Subject = "Ayşe Yılmaz servis hatırlatması",
                Body = "Ayşe Hanım, aracınız hazır.",
                IdempotencyKey = "privacy-email-1",
                Status = "Queued"
            });
            await db.SaveChangesAsync();
        }

        await using (var db = CreateContext(databaseName, tenantA, userA))
        {
            db.Users.Add(new UserAccount
            {
                Id = userA,
                Email = "ayse.yilmaz@example.com",
                FirstName = "Ayşe",
                LastName = "Yılmaz"
            });
            db.VehicleOwnerships.Add(new VehicleOwnership { Id = ownershipA, VehicleId = vehicleA, UserId = userA });
            db.HistoryGrants.Add(new HistoryGrant { Id = historyGrantA, VehicleId = vehicleA, OwnerUserId = userA, ShopTenantId = tenantA });
            await db.SaveChangesAsync();
        }

        await using (var db = CreateContext(databaseName, tenantB, Guid.NewGuid()))
        {
            db.Customers.Add(new Customer { Id = customerB, FirstName = "Bora", LastName = "Başka" });
            db.WorkOrders.Add(new WorkOrder
            {
                Id = workOrderB,
                Number = "B-2002",
                CustomerId = customerA,
                VehicleId = vehicleA,
                CustomerComplaint = "Diğer işletmenin kaydı görünmemeli."
            });
            db.Appointments.Add(new Appointment
            {
                CustomerId = customerA,
                VehicleId = vehicleA,
                StartsAt = now.AddDays(2),
                Reason = "Diğer işletme randevusu"
            });
            db.CashEntries.Add(new CashEntry
            {
                Type = "Income",
                Category = "Diğer",
                Description = "Diğer işletme kasası",
                Amount = 99,
                WorkOrderId = workOrderB
            });
            await db.SaveChangesAsync();
        }

        return new SeedIds(tenantA, tenantB, userA, customerA, vehicleA, workOrderA, documentA, appointmentA, cashA, ownershipA, historyGrantA, emailA);
    }

    [Fact]
    public async Task Export_ReturnsCurrentTenantDataAndHidesSensitiveStorageKeys()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedAsync(databaseName);
        await using var db = CreateContext(databaseName, seed.TenantA, seed.UserA);

        var file = await CustomerPrivacy.ExportAsync(db, new TenantScope { TenantId = seed.TenantA, UserId = seed.UserA }, seed.CustomerA);
        Assert.NotNull(file);
        Assert.Equal(1, file.WorkOrderCount);
        Assert.Equal(1, file.DocumentCount);

        var json = Encoding.UTF8.GetString(file.Content);
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        Assert.Equal(CustomerPrivacy.ExportFormat, root.GetProperty("format").GetString());
        Assert.Equal("Ayşe Yılmaz", root.GetProperty("customer").GetProperty("name").GetString());
        Assert.Equal("ayse.yilmaz@example.com", root.GetProperty("customer").GetProperty("email").GetString());
        Assert.Single(root.GetProperty("vehicles").EnumerateArray());
        var order = Assert.Single(root.GetProperty("workOrders").EnumerateArray());
        Assert.Equal("A-1001", order.GetProperty("number").GetString());
        Assert.Equal(1, order.GetProperty("documents").GetArrayLength());
        Assert.Equal("Ayse-Yilmaz-servis.pdf", Assert.Single(order.GetProperty("documents").EnumerateArray()).GetProperty("fileName").GetString());
        var invite = Assert.Single(root.GetProperty("portalInvites").EnumerateArray());
        Assert.Equal("ayse.yilmaz@example.com", invite.GetProperty("email").GetString());
        Assert.DoesNotContain("B-2002", json);
        Assert.DoesNotContain("Diğer işletme", json);
        Assert.DoesNotContain("abc123storagekey", json);
        Assert.DoesNotContain("token-hash-secret", json);

        var audit = await db.AuditEvents.SingleAsync(x => x.FieldName == "DataExport");
        Assert.Equal(seed.TenantA, audit.TenantId);
        Assert.Equal(seed.CustomerA, audit.EntityId);
    }

    [Fact]
    public async Task Anonymize_RedactsPersonalDataAndKeepsLegalRecords()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedAsync(databaseName);
        await using (var db = CreateContext(databaseName, seed.TenantA, seed.UserA))
        {
            var result = await CustomerPrivacy.AnonymizeAsync(
                db,
                new TenantScope { TenantId = seed.TenantA, UserId = seed.UserA },
                seed.CustomerA,
                "Ayşe Yılmaz, 10.12.2026 tarihli e-posta ile silme talebinde bulundu.");
            Assert.NotNull(result);
            Assert.False(result.AlreadyAnonymized);
            Assert.Equal(1, result.AnonymizedWorkOrders);
            Assert.Equal(1, result.RevokedPortalInvites);
            Assert.Equal(1, result.RevokedPortalOwnerships);
            Assert.Equal(1, result.RevokedHistoryGrants);
            Assert.Equal(1, result.CancelledAppointments);
        }

        await using var verify = CreateContext(databaseName, seed.TenantA, seed.UserA);
        var customer = await verify.Customers.SingleAsync(x => x.Id == seed.CustomerA);
        Assert.Equal("Anonim", customer.FirstName);
        Assert.Equal("Müşteri", customer.LastName);
        Assert.Null(customer.CompanyName);
        Assert.Null(customer.Phone);
        Assert.Null(customer.Email);
        Assert.Null(customer.Notes);
        Assert.NotNull(customer.AnonymizedAt);

        Assert.Empty(await verify.PortalInvites.Where(x => x.CustomerId == seed.CustomerA).ToListAsync());
        var order = await verify.WorkOrders.SingleAsync(x => x.Id == seed.WorkOrderA);
        Assert.Contains("[gizlendi]", order.CustomerComplaint);
        Assert.DoesNotContain("Ayşe", order.CustomerComplaint);
        Assert.DoesNotContain("0532", order.CustomerComplaint);
        Assert.DoesNotContain("Ayşe", order.InternalNotes);
        var line = await verify.WorkOrderLines.SingleAsync(x => x.WorkOrderId == seed.WorkOrderA);
        Assert.DoesNotContain("Ayşe", line.Description);
        var diagnosis = await verify.WorkOrderDiagnoses.SingleAsync(x => x.WorkOrderId == seed.WorkOrderA);
        Assert.DoesNotContain("Ayşe", diagnosis.Note);
        var activity = await verify.WorkOrderActivities.SingleAsync(x => x.WorkOrderId == seed.WorkOrderA);
        Assert.DoesNotContain("Ayşe", activity.Summary);
        Assert.DoesNotContain("0532", activity.Note);
        var check = await verify.WorkOrderQualityCheckItems.SingleAsync(x => x.WorkOrderId == seed.WorkOrderA);
        Assert.DoesNotContain("Ayşe", check.Note);
        var statusChange = await verify.WorkOrderStatusChanges.SingleAsync(x => x.WorkOrderId == seed.WorkOrderA);
        Assert.DoesNotContain("Ayşe", statusChange.Note);

        var document = await verify.WorkOrderDocuments.SingleAsync(x => x.Id == seed.DocumentA);
        Assert.DoesNotContain("Ayse", document.FileName);
        Assert.Equal("abc123storagekey", document.StorageKey);
        var cash = await verify.CashEntries.SingleAsync(x => x.Id == seed.CashA);
        Assert.Equal(1500m, cash.Amount);
        Assert.DoesNotContain("Ayşe", cash.Description);
        var appointment = await verify.Appointments.SingleAsync(x => x.Id == seed.AppointmentA);
        Assert.Equal("Cancelled", appointment.Status);
        Assert.DoesNotContain("Ayşe", appointment.Reason);
        var outbox = await verify.EmailOutbox.SingleAsync(x => x.Id == seed.EmailA);
        Assert.Equal("anonim@silinmis.invalid", outbox.To);
        Assert.Equal("Cancelled", outbox.Status);
        Assert.DoesNotContain("Ayşe", outbox.Subject);
        Assert.DoesNotContain("Ayşe Hanım", outbox.Body);

        var ownership = await verify.VehicleOwnerships.SingleAsync(x => x.Id == seed.OwnershipA);
        Assert.NotNull(ownership.ValidTo);
        var grant = await verify.HistoryGrants.SingleAsync(x => x.Id == seed.HistoryGrantA);
        Assert.NotNull(grant.RevokedAt);

        var audit = await verify.AuditEvents.SingleAsync(x => x.FieldName == "Anonymization");
        Assert.Equal(seed.TenantA, audit.TenantId);
        Assert.Equal(seed.UserA, audit.UserId);
        Assert.DoesNotContain("Ayşe", audit.Reason);
        Assert.DoesNotContain("ayse.yilmaz@example.com", audit.BeforeValue + audit.AfterValue);
        var oldAudit = await verify.AuditEvents.SingleAsync(x => x.FieldName == "Contact");
        Assert.DoesNotContain("Ayşe Yılmaz", oldAudit.BeforeValue);
        Assert.DoesNotContain("ayse.yilmaz@example.com", oldAudit.AfterValue);

        var export = await CustomerPrivacy.ExportAsync(verify, new TenantScope { TenantId = seed.TenantA, UserId = seed.UserA }, seed.CustomerA);
        Assert.NotNull(export);
        var json = Encoding.UTF8.GetString(export.Content);
        Assert.DoesNotContain("ayse.yilmaz@example.com", json);
        Assert.Contains("Anonim Müşteri", json);
        Assert.Contains("A-1001", json);
        Assert.Contains("34 TEST 01", json);
    }

    [Fact]
    public async Task Anonymize_IsTenantScopedAndIdempotent()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedAsync(databaseName);

        await using (var otherTenant = CreateContext(databaseName, seed.TenantB, Guid.NewGuid()))
        {
            var blocked = await CustomerPrivacy.AnonymizeAsync(
                otherTenant,
                new TenantScope { TenantId = seed.TenantB, UserId = Guid.NewGuid() },
                seed.CustomerA,
                "Yetkisiz kiracı denemesi.");
            Assert.Null(blocked);
        }

        await using (var db = CreateContext(databaseName, seed.TenantA, seed.UserA))
        {
            var first = await CustomerPrivacy.AnonymizeAsync(
                db,
                new TenantScope { TenantId = seed.TenantA, UserId = seed.UserA },
                seed.CustomerA,
                "Veri sahibi silme talebi.");
            Assert.NotNull(first);
            var second = await CustomerPrivacy.AnonymizeAsync(
                db,
                new TenantScope { TenantId = seed.TenantA, UserId = seed.UserA },
                seed.CustomerA,
                "İkinci deneme.");
            Assert.NotNull(second);
            Assert.True(second.AlreadyAnonymized);
            Assert.Equal(first.AnonymizedAt, second.AnonymizedAt);
        }

        await using var verify = CreateContext(databaseName, seed.TenantA, seed.UserA);
        Assert.Equal(1, await verify.AuditEvents.CountAsync(x => x.FieldName == "Anonymization"));
        Assert.Equal("Anonim", (await verify.Customers.SingleAsync(x => x.Id == seed.CustomerA)).FirstName);
    }

    [Fact]
    public async Task Anonymize_RejectsShortReason()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var seed = await SeedAsync(databaseName);
        await using var db = CreateContext(databaseName, seed.TenantA, seed.UserA);

        await Assert.ThrowsAsync<ArgumentException>(() => CustomerPrivacy.AnonymizeAsync(
            db,
            new TenantScope { TenantId = seed.TenantA, UserId = seed.UserA },
            seed.CustomerA,
            "kısa"));
    }
}
