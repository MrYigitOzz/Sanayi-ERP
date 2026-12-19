using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Owner-controlled provisioning console. There is no public sign-up: a platform owner creates
/// tenants and the first owner account, and can reveal/reset the generated passwords for support.
/// </summary>
public static class PlatformEndpoints
{
    private static readonly string[] Roles = ["Owner", "Manager", "Advisor", "Technician", "Accountant"];

    public static void MapPlatformEndpoints(this RouteGroupBuilder api)
    {
        var platform = api.MapGroup("/platform").RequireAuthorization("PlatformOwner");

        platform.MapGet("/plans", () => Results.Ok(SubscriptionPlans.All));

        platform.MapGet("/plans/catalog", async (AppDbContext db) =>
        {
            var rows = await db.ServicePlans.AsNoTracking().OrderBy(x => x.SortOrder).ThenBy(x => x.Code).ToListAsync();
            var counts = await db.Subscriptions.IgnoreQueryFilters()
                .Where(x => x.Status != SubscriptionStatus.Cancelled)
                .GroupBy(x => x.PlanCode).Select(group => new { PlanCode = group.Key, Count = group.Count() })
                .ToDictionaryAsync(x => x.PlanCode, x => x.Count);
            return Results.Ok(rows.Select(x => new
            {
                x.Code, x.Name, x.MonthlyPrice, x.YearlyPrice, x.Currency, x.Description,
                features = x.FeaturesCsv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries),
                x.MaxUsers, x.SortOrder, x.IsActive, x.UpdatedAt, subscriptionCount = counts.GetValueOrDefault(x.Code)
            }));
        });

        platform.MapPost("/plans", async (ServicePlanRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            var code = request.Code?.Trim().ToLowerInvariant();
            if (code is not { Length: >= 2 and <= 40 } || !code.All(c => char.IsAsciiLetterOrDigit(c) || c == '-') || code[0] == '-')
                return Results.BadRequest(new { message = "Plan kodu 2–40 karakter olmalı; yalnızca küçük harf, rakam ve tire kullanın." });
            var error = ValidatePlanFields(request, out var features);
            if (error is not null) return Results.BadRequest(new { message = error });
            if (await db.ServicePlans.AnyAsync(x => x.Code == code)) return Results.Conflict(new { message = "Bu kodla bir plan zaten var." });
            var sortOrder = request.SortOrder ?? (await db.ServicePlans.MaxAsync(x => (int?)x.SortOrder) ?? 0) + 1;
            var plan = new ServicePlan
            {
                Code = code,
                Name = request.Name!.Trim(),
                MonthlyPrice = request.MonthlyPrice,
                YearlyPrice = request.YearlyPrice,
                Currency = "TRY",
                Description = request.Description?.Trim() ?? "",
                FeaturesCsv = string.Join(',', features),
                MaxUsers = request.MaxUsers,
                IsActive = request.IsActive,
                SortOrder = sortOrder
            };
            db.ServicePlans.Add(plan);
            db.AuditEvents.Add(new AuditEvent
            {
                UserId = UserId(actor), EntityType = "ServicePlan", EntityId = plan.Id,
                FieldName = "Created", AfterValue = $"{plan.Code} · {plan.Name}", Reason = "Platform sahibi yeni plan ekledi."
            });
            await db.SaveChangesAsync();
            await PlanCatalog.RefreshAsync(db);
            return Results.Created($"/api/v1/platform/plans/{plan.Code}", new { plan.Code, plan.Name, plan.MonthlyPrice, plan.YearlyPrice, plan.Description, features, plan.MaxUsers, plan.IsActive, plan.SortOrder });
        });

        platform.MapPut("/plans/{code}", async (string code, ServicePlanRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            var plan = await db.ServicePlans.SingleOrDefaultAsync(x => x.Code == code);
            if (plan is null) return Results.NotFound();
            var error = ValidatePlanFields(request, out var features);
            if (error is not null) return Results.BadRequest(new { message = error });
            var newCode = string.IsNullOrWhiteSpace(request.Code) ? plan.Code : request.Code.Trim().ToLowerInvariant();
            if (newCode != plan.Code)
            {
                if (newCode.Length is < 2 or > 40 || !newCode.All(c => char.IsAsciiLetterOrDigit(c) || c == '-') || newCode[0] == '-')
                    return Results.BadRequest(new { message = "Plan kodu 2–40 karakter olmalı; yalnızca küçük harf, rakam ve tire kullanın." });
                if (await db.ServicePlans.AnyAsync(x => x.Code == newCode)) return Results.Conflict(new { message = "Bu kodla başka bir plan var." });
            }
            var isFirstPlan = !await db.ServicePlans.AnyAsync(x => x.Id != plan.Id && x.SortOrder < plan.SortOrder);
            if (!request.IsActive && isFirstPlan)
                return Results.Conflict(new { message = "İlk plan (en düşük sıralama) kapatılamaz." });
            if (!request.IsActive && await db.Subscriptions.IgnoreQueryFilters().AnyAsync(x => x.PlanCode == plan.Code && x.Status != SubscriptionStatus.Cancelled))
                return Results.Conflict(new { message = "Bu plana bağlı abonelikler var; plan kapatılamaz." });

            var before = $"{plan.Code} · {plan.Name} · {plan.MonthlyPrice:N2}/{plan.YearlyPrice:N2} · {plan.FeaturesCsv}";
            await using var tx = await db.Database.BeginTransactionAsync();
            if (newCode != plan.Code)
            {
                // Existing subscriptions and invoices follow the renamed plan code.
                await db.Subscriptions.IgnoreQueryFilters().Where(x => x.PlanCode == plan.Code)
                    .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.PlanCode, newCode));
                await db.Invoices.IgnoreQueryFilters().Where(x => x.PlanCode == plan.Code)
                    .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.PlanCode, newCode));
                plan.Code = newCode;
            }
            plan.Name = request.Name!.Trim();
            plan.MonthlyPrice = request.MonthlyPrice;
            plan.YearlyPrice = request.YearlyPrice;
            plan.Description = request.Description?.Trim() ?? "";
            plan.FeaturesCsv = string.Join(',', features);
            plan.MaxUsers = request.MaxUsers;
            plan.IsActive = request.IsActive;
            if (request.SortOrder is int sort) plan.SortOrder = sort;
            plan.UpdatedAt = DateTimeOffset.UtcNow;
            db.AuditEvents.Add(new AuditEvent
            {
                UserId = UserId(actor),
                EntityType = "ServicePlan",
                EntityId = plan.Id,
                FieldName = "Updated",
                BeforeValue = before,
                AfterValue = $"{plan.Code} · {plan.Name} · {plan.MonthlyPrice:N2}/{plan.YearlyPrice:N2} · {plan.FeaturesCsv}",
                Reason = "Platform sahibi plan kataloğunu güncelledi."
            });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            await PlanCatalog.RefreshAsync(db);
            return Results.Ok(new { plan.Code, plan.Name, plan.MonthlyPrice, plan.YearlyPrice, plan.Description, features, plan.MaxUsers, plan.IsActive, plan.SortOrder, plan.UpdatedAt });
        });

        // Audit records live in the AuditEvents table. Platform owners can inspect them here
        // without needing direct database access; tenant filtering keeps the list readable.
        platform.MapGet("/audit", async (Guid? tenantId, string? entityType, string? actor, string? reason, DateOnly? from, DateOnly? to, int? offset, int? limit, AppDbContext db) =>
        {
            var take = Math.Clamp(limit ?? 50, 1, 250);
            var skip = Math.Max(0, offset ?? 0);
            var query = BuildAuditQuery(db, tenantId, entityType, actor, reason, from, to);
            var total = await query.CountAsync();
            var events = await query.OrderByDescending(x => x.ChangedAt).Skip(skip).Take(take).ToListAsync();
            return Results.Ok(new { items = await MapAuditRowsAsync(db, events), total, offset = skip, limit = take });
        });

        platform.MapGet("/audit/entity-types", async (AppDbContext db) =>
            Results.Ok(await db.AuditEvents.AsNoTracking().Select(x => x.EntityType).Distinct().OrderBy(x => x).Take(100).ToListAsync()));

        platform.MapGet("/audit/export", async (Guid? tenantId, string? entityType, string? actor, string? reason, DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var events = await BuildAuditQuery(db, tenantId, entityType, actor, reason, from, to)
                .OrderByDescending(x => x.ChangedAt).Take(50_000).ToListAsync();
            var rows = await MapAuditRowsAsync(db, events);
            var csv = new System.Text.StringBuilder();
            csv.AppendLine("Zaman;İşletme;Kullanıcı;Kayıt;Alan;Önce;Sonra;Açıklama");
            foreach (var row in rows)
                csv.AppendLine(string.Join(';', new[]
                {
                    row.ChangedAt.ToString("dd.MM.yyyy HH:mm"), row.TenantName, row.UserName, row.EntityType,
                    row.FieldName, row.BeforeValue, row.AfterValue, row.Reason
                }.Select(CsvValue)));
            var bytes = new System.Text.UTF8Encoding(encoderShouldEmitUTF8Identifier: true).GetBytes(csv.ToString());
            return Results.File(bytes, "text/csv; charset=utf-8", $"denetim-kaydi-{DateTime.UtcNow:yyyyMMdd-HHmm}.csv");
        });

        platform.MapGet("/businesses", async (AppDbContext db) =>
        {
            var businesses = await db.Businesses.AsNoTracking().OrderByDescending(x => x.CreatedAt).ToListAsync();
            var businessIds = businesses.Select(x => x.Id).ToList();
            var memberships = await db.Memberships.IgnoreQueryFilters().AsNoTracking()
                .Where(x => businessIds.Contains(x.TenantId) && x.IsActive).ToListAsync();
            var userIds = memberships.Select(x => x.UserId).Distinct().ToList();
            var users = await db.Users.AsNoTracking().Where(x => userIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
            var subscriptions = await db.Subscriptions.IgnoreQueryFilters().AsNoTracking()
                .Where(x => businessIds.Contains(x.TenantId)).OrderByDescending(x => x.CreatedAt).ToListAsync();
            var invoices = await db.Invoices.IgnoreQueryFilters().AsNoTracking()
                .Where(x => businessIds.Contains(x.TenantId)).OrderByDescending(x => x.IssuedAt).ToListAsync();
            var invoiceIds = invoices.Select(x => x.Id).ToList();
            var payments = await db.Payments.IgnoreQueryFilters().AsNoTracking()
                .Where(x => invoiceIds.Contains(x.InvoiceId)).ToListAsync();

            return Results.Ok(businesses.Select(business =>
            {
                var owners = memberships.Where(x => x.TenantId == business.Id && x.Role == "Owner").ToList();
                var owner = owners.Select(x => users.GetValueOrDefault(x.UserId)).FirstOrDefault(x => x is not null);
                var subscription = subscriptions.FirstOrDefault(x => x.TenantId == business.Id);
                var lastInvoice = invoices.FirstOrDefault(x => x.TenantId == business.Id);
                var lastPayment = lastInvoice is null ? null : payments.FirstOrDefault(x => x.InvoiceId == lastInvoice.Id);
                return new
                {
                    business.Id,
                    business.Name,
                    business.Slug,
                    business.City,
                    business.District,
                    business.AddressLine,
                    business.Phone,
                    business.CreatedAt,
                    business.Status,
                    lastInvoiceStatus = lastInvoice?.Status.ToString(),
                    lastPaymentStatus = lastPayment?.Status.ToString(),
                    lastInvoiceDueAt = lastInvoice?.DueAt,
                    ownerName = owner?.DisplayName,
                    ownerEmail = owner?.Email,
                    userCount = memberships.Count(x => x.TenantId == business.Id),
                    subscription = subscription is null ? null : new
                    {
                        status = subscription.Status.ToString(),
                        subscription.TrialEndsAt,
                        subscription.PlanCode,
                        planName = PlanName(subscription.PlanCode),
                        subscription.BillingCycle,
                        billingCycleLabel = SubscriptionPlans.CycleLabel(subscription.BillingCycle),
                        subscription.BaseMonthlyPrice,
                        subscription.MonthlyPrice,
                        periodPrice = subscription.MonthlyPrice,
                        subscription.Currency
                    }
                };
            }));
        });

        platform.MapPost("/businesses", async (PlatformBusinessRequest request, AppDbContext db, PasswordVaultService vault, ClaimsPrincipal actor, IConfiguration configuration) =>
        {
            var name = request.Name?.Trim();
            var city = request.City?.Trim();
            var district = request.District?.Trim();
            var address = request.AddressLine?.Trim();
            var firstName = request.OwnerFirstName?.Trim();
            var lastName = request.OwnerLastName?.Trim();
            var email = AuthEndpoints.NormalizeEmail(request.OwnerEmail ?? "");
            var slug = AuthEndpoints.NormalizeSlug(request.Slug ?? name ?? "");

            if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(city) || string.IsNullOrWhiteSpace(district) || string.IsNullOrWhiteSpace(address)
                || string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(lastName) || !AuthEndpoints.IsValidEmail(email) || string.IsNullOrWhiteSpace(slug))
                return Results.BadRequest(new { message = "İşletme adı, il, ilçe, adres, sahip adı/soyadı, geçerli e-posta ve kısa ad gerekli." });
            if (name.Length > 160 || city.Length > 80 || district.Length > 80 || address.Length > 300 || firstName.Length > 80 || lastName.Length > 80 || slug.Length > 120)
                return Results.BadRequest(new { message = "Alanlardan biri izin verilen uzunluğu aşıyor." });
            if (await db.Businesses.AnyAsync(x => x.Slug == slug)) return Results.Conflict(new { message = "Bu işletme kısa adı zaten kullanılıyor." });
            if (await db.Users.AnyAsync(x => x.Email == email)) return Results.Conflict(new { message = "Bu e-posta ile zaten bir kullanıcı hesabı var. Mevcut hesaba işletme sahipliği ekleyin." });

            var planCode = request.PlanCode?.Trim().ToLowerInvariant();
            var plan = SubscriptionPlans.Find(planCode);
            if (plan is null)
                return Results.BadRequest(new { message = "Geçerli bir plan seçin." });
            var billingCycle = SubscriptionPlans.NormalizeCycle(request.BillingCycle);
            var listPrice = SubscriptionPlans.PriceFor(plan.Code, billingCycle);
            var price = request.MonthlyPrice is decimal requestedPrice ? requestedPrice : listPrice;
            if (price < 0 || price > listPrice)
                return Results.BadRequest(new { message = $"{SubscriptionPlans.CycleLabel(billingCycle)} ücreti sıfırdan küçük veya {plan.Name} planının liste fiyatından ({listPrice:N0} ₺) yüksek olamaz." });

            var now = DateTimeOffset.UtcNow;
            var business = new Business
            {
                Name = name,
                Slug = slug,
                City = city,
                District = district,
                AddressLine = address,
                PostalCode = string.IsNullOrWhiteSpace(request.PostalCode) ? null : request.PostalCode.Trim(),
                Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim()
            };
            var owner = new UserAccount { Email = email, FirstName = firstName, LastName = lastName };
            var password = SecurePassword.Generate();
            var actorId = UserId(actor);
            AccountProvisioning.SetPassword(owner, password, db, vault, actorId);
            db.Businesses.Add(business);
            db.Users.Add(owner);
            db.Memberships.Add(new Membership { TenantId = business.Id, UserId = owner.Id, Role = "Owner", JobTitle = "ServiceManager" });
            db.Branches.Add(new Branch { TenantId = business.Id, Name = "Merkez", City = business.City, District = business.District, AddressLine = business.AddressLine, Phone = business.Phone, IsActive = true });

            var trialDays = request.TrialDays is int days ? Math.Clamp(days, 0, 365) : 30;
            db.Subscriptions.Add(new Subscription
            {
                TenantId = business.Id,
                TrialStartsAt = now,
                TrialEndsAt = now.AddDays(trialDays),
                PlanCode = plan.Code,
                BillingCycle = billingCycle,
                BaseMonthlyPrice = listPrice,
                MonthlyPrice = price,
                Currency = plan.Currency,
                Status = SubscriptionStatus.Trial
            });
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = business.Id,
                UserId = actorId,
                EntityType = "Business",
                EntityId = business.Id,
                FieldName = "Provisioned",
                AfterValue = email,
                Reason = "Platform sahibi tarafından işletme ve sahip hesabı oluşturuldu."
            });
            await db.SaveChangesAsync();

            return Results.Created($"/api/v1/platform/businesses/{business.Id}", new
            {
                business = new { business.Id, business.Name, business.Slug, business.City, business.District },
                owner = new { owner.Id, owner.DisplayName, owner.Email },
                password,
                message = "İşletme oluşturuldu. Bu parolayı işletme sahibine güvenli bir kanaldan iletin; gerektiğinde panelden yeniden görüntüleyebilirsiniz."
            });
        });

        // Platform-side subscription editing: plan, cycle, period price and trial end.
        platform.MapPut("/businesses/{businessId:guid}/subscription", async (Guid businessId, PlatformSubscriptionRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == businessId);
            if (business is null) return Results.NotFound();
            var subscription = await db.Subscriptions.IgnoreQueryFilters().Where(x => x.TenantId == businessId).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (subscription is null) return Results.Conflict(new { message = "Bu işletmenin aboneliği yok." });
            var plan = SubscriptionPlans.Find(request.PlanCode);
            if (plan is null) return Results.BadRequest(new { message = "Geçerli bir plan seçin." });
            var cycle = SubscriptionPlans.NormalizeCycle(request.BillingCycle);
            if (request.PeriodPrice is < 0) return Results.BadRequest(new { message = "Dönem ücreti negatif olamaz." });
            if (request.TrialEndsAt is DateTimeOffset trial && (trial < DateTimeOffset.UtcNow.AddDays(-1) || trial > DateTimeOffset.UtcNow.AddYears(2)))
                return Results.BadRequest(new { message = "Deneme bitişi geçmişte veya 2 yıldan ileri olamaz." });
            if ((request.Reason?.Trim().Length ?? 0) > 500) return Results.BadRequest(new { message = "Gerekçe en fazla 500 karakter olabilir." });
            var basePrice = SubscriptionPlans.PriceFor(plan.Code, cycle);
            var before = $"{subscription.PlanCode} · {subscription.BillingCycle} · liste {subscription.BaseMonthlyPrice:N2} · ücret {subscription.MonthlyPrice:N2} · deneme {subscription.TrialEndsAt:dd.MM.yyyy}";
            subscription.PlanCode = plan.Code;
            subscription.BillingCycle = cycle;
            subscription.BaseMonthlyPrice = basePrice;
            subscription.MonthlyPrice = request.PeriodPrice ?? basePrice;
            if (request.TrialEndsAt is DateTimeOffset trialEnd)
            {
                subscription.TrialEndsAt = trialEnd;
                // Trial is a workflow state: it only applies while the end date is in the
                // future. Extending sets Trial; moving it into the past leaves Trial.
                if (subscription.Status != SubscriptionStatus.Cancelled)
                {
                    if (trialEnd > DateTimeOffset.UtcNow) subscription.Status = SubscriptionStatus.Trial;
                    else if (subscription.Status == SubscriptionStatus.Trial) subscription.Status = SubscriptionStatus.Active;
                }
            }
            subscription.PendingPlanCode = null;
            subscription.PendingBillingCycle = null;
            subscription.PendingEffectiveOn = null;
            subscription.PendingBaseMonthlyPrice = null;
            subscription.PendingMonthlyPrice = null;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = businessId, UserId = UserId(actor), EntityType = "Subscription", EntityId = subscription.Id,
                FieldName = "PlatformUpdate", BeforeValue = before,
                AfterValue = $"{subscription.PlanCode} · {subscription.BillingCycle} · liste {subscription.BaseMonthlyPrice:N2} · ücret {subscription.MonthlyPrice:N2} · deneme {subscription.TrialEndsAt:dd.MM.yyyy}",
                Reason = string.IsNullOrWhiteSpace(request.Reason) ? "Platform sahibi aboneliği güncelledi." : request.Reason.Trim()
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { subscription.Id, subscription.PlanCode, planName = PlanName(subscription.PlanCode), subscription.BillingCycle, subscription.BaseMonthlyPrice, subscription.MonthlyPrice, subscription.TrialEndsAt, status = subscription.Status.ToString() });
        });

        // Lifecycle: Suspended keeps the app readable, Closed blocks access entirely.
        platform.MapPost("/businesses/{businessId:guid}/status", async (Guid businessId, PlatformBusinessStatusRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            var status = request.Status?.Trim();
            if (status is not ("Active" or "Suspended" or "Closed"))
                return Results.BadRequest(new { message = "Durum Active, Suspended veya Closed olmalı." });
            var reason = request.Reason?.Trim();
            if (reason is not { Length: >= 10 and <= 500 })
                return Results.BadRequest(new { message = "İşlem gerekçesi 10–500 karakter olmalıdır." });
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == businessId);
            if (business is null) return Results.NotFound();
            var before = business.Status;
            business.Status = status;
            var subscription = await db.Subscriptions.IgnoreQueryFilters().Where(x => x.TenantId == businessId).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (subscription is not null)
            {
                if (status == "Closed" && subscription.Status != SubscriptionStatus.Cancelled)
                    subscription.Status = SubscriptionStatus.Cancelled;
                else if (status == "Active" && subscription.Status == SubscriptionStatus.Cancelled)
                    subscription.Status = subscription.TrialEndsAt > DateTimeOffset.UtcNow ? SubscriptionStatus.Trial : SubscriptionStatus.Active;
            }
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = businessId, UserId = UserId(actor), EntityType = "Business", EntityId = businessId,
                FieldName = "Status", BeforeValue = before, AfterValue = status, Reason = reason
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { business.Id, business.Status, subscriptionStatus = subscription?.Status.ToString() });
        });

        platform.MapGet("/invoices", async (Guid? tenantId, string? status, string? paymentStatus, int? take, AppDbContext db) =>
        {
            var query = db.Invoices.IgnoreQueryFilters().AsNoTracking();
            if (tenantId is Guid businessId) query = query.Where(x => x.TenantId == businessId);
            if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<InvoiceStatus>(status, true, out var parsed)) query = query.Where(x => x.Status == parsed);
            if (!string.IsNullOrWhiteSpace(paymentStatus) && Enum.TryParse<PaymentStatus>(paymentStatus, true, out var paymentParsed))
            {
                var matchingInvoiceIds = db.Payments.IgnoreQueryFilters().Where(p => p.Status == paymentParsed).Select(p => p.InvoiceId);
                query = query.Where(x => matchingInvoiceIds.Contains(x.Id));
            }
            var rows = await query.OrderByDescending(x => x.IssuedAt).Take(Math.Clamp(take ?? 50, 1, 200)).ToListAsync();
            var tenantIds = rows.Select(x => x.TenantId).Distinct().ToList();
            var names = await db.Businesses.AsNoTracking().Where(x => tenantIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var invoiceIds = rows.Select(x => x.Id).ToList();
            var payments = await db.Payments.IgnoreQueryFilters().AsNoTracking().Where(x => invoiceIds.Contains(x.InvoiceId)).ToListAsync();
            return Results.Ok(rows.Select(x =>
            {
                var payment = payments.FirstOrDefault(p => p.InvoiceId == x.Id);
                return new PlatformInvoiceDto(x.Id, x.TenantId, names.GetValueOrDefault(x.TenantId), x.Number, x.PlanCode,
                    PlanName(x.PlanCode), x.Amount, x.Currency, x.Status.ToString(), x.IssuedAt, x.DueAt,
                    payment?.Id, payment?.Status.ToString(), payment?.PaidAt);
            }).ToList());
        });

        platform.MapPost("/invoices/{id:guid}/mark-paid", async (Guid id, PlatformActionRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            var reason = request.Reason?.Trim();
            if (reason is not { Length: >= 10 and <= 500 }) return Results.BadRequest(new { message = "İşlem gerekçesi 10–500 karakter olmalıdır." });
            var invoice = await db.Invoices.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id);
            if (invoice is null) return Results.NotFound();
            if (invoice.Status == InvoiceStatus.Paid) return Results.Conflict(new { message = "Fatura zaten ödenmiş." });
            if (invoice.Status == InvoiceStatus.Void) return Results.Conflict(new { message = "İptal edilen faturaya ödeme işlenemez." });
            var payment = await db.Payments.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.InvoiceId == id);
            if (payment is null)
            {
                payment = new Payment { TenantId = invoice.TenantId, InvoiceId = invoice.Id, Amount = invoice.Amount, Currency = invoice.Currency, IdempotencyKey = $"manual:{invoice.Id:N}" };
                db.Payments.Add(payment);
            }
            var before = $"{invoice.Status} · ödeme {payment.Status}";
            payment.Status = PaymentStatus.Succeeded;
            payment.PaidAt = DateTimeOffset.UtcNow;
            payment.ProviderReference = $"manual:platform:{UserId(actor):N}";
            invoice.Status = InvoiceStatus.Paid;
            var subscription = await db.Subscriptions.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == invoice.SubscriptionId);
            if (subscription is not null && subscription.Status != SubscriptionStatus.Cancelled) subscription.Status = SubscriptionStatus.Active;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = invoice.TenantId, UserId = UserId(actor), EntityType = "Invoice", EntityId = invoice.Id,
                FieldName = "MarkPaid", BeforeValue = before, AfterValue = $"Paid · ödeme Succeeded · {invoice.Amount:N2} {invoice.Currency}",
                Reason = reason
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { invoice.Id, status = invoice.Status.ToString(), paymentStatus = payment.Status.ToString() });
        });

        platform.MapPost("/invoices/{id:guid}/void", async (Guid id, PlatformActionRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            var reason = request.Reason?.Trim();
            if (reason is not { Length: >= 10 and <= 500 }) return Results.BadRequest(new { message = "İşlem gerekçesi 10–500 karakter olmalıdır." });
            var invoice = await db.Invoices.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id);
            if (invoice is null) return Results.NotFound();
            if (invoice.Status == InvoiceStatus.Paid) return Results.Conflict(new { message = "Ödenmiş fatura iptal edilemez; önce iade işlemi yapın." });
            if (invoice.Status == InvoiceStatus.Void) return Results.Ok(new { invoice.Id, status = invoice.Status.ToString() });
            var payment = await db.Payments.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.InvoiceId == id);
            if (payment is not null && payment.Status == PaymentStatus.Pending) payment.Status = PaymentStatus.Failed;
            var before = invoice.Status.ToString();
            invoice.Status = InvoiceStatus.Void;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = invoice.TenantId, UserId = UserId(actor), EntityType = "Invoice", EntityId = invoice.Id,
                FieldName = "Void", BeforeValue = before, AfterValue = "Void", Reason = reason
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { invoice.Id, status = invoice.Status.ToString() });
        });

        platform.MapPost("/invoices/{id:guid}/refund", async (Guid id, PlatformActionRequest request, AppDbContext db, ClaimsPrincipal actor) =>
        {
            var reason = request.Reason?.Trim();
            if (reason is not { Length: >= 10 and <= 500 }) return Results.BadRequest(new { message = "İşlem gerekçesi 10–500 karakter olmalıdır." });
            var invoice = await db.Invoices.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id);
            if (invoice is null) return Results.NotFound();
            if (invoice.Status != InvoiceStatus.Paid) return Results.Conflict(new { message = "Yalnızca ödenmiş fatura iade edilebilir." });
            var payment = await db.Payments.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.InvoiceId == id);
            if (payment is null || payment.Status != PaymentStatus.Succeeded) return Results.Conflict(new { message = "İade edilecek başarılı ödeme kaydı yok." });
            payment.Status = PaymentStatus.Refunded;
            payment.PaidAt = null;
            invoice.Status = InvoiceStatus.Open;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = invoice.TenantId, UserId = UserId(actor), EntityType = "Invoice", EntityId = invoice.Id,
                FieldName = "Refund", BeforeValue = $"Paid · {invoice.Amount:N2} {invoice.Currency}", AfterValue = "Open · ödeme Refunded",
                Reason = reason
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { invoice.Id, status = invoice.Status.ToString(), paymentStatus = payment.Status.ToString() });
        });

        // Manual activation is an explicit platform override used when no payment provider is
        // connected; it is audited like any other billing change.
        platform.MapPost("/businesses/{businessId:guid}/subscription/activate", async (Guid businessId, PlatformActionRequest request, AppDbContext db, ClaimsPrincipal actor, RealtimeStream stream) =>
        {
            var reason = request.Reason?.Trim();
            if (reason is not { Length: >= 10 and <= 500 }) return Results.BadRequest(new { message = "İşlem gerekçesi 10–500 karakter olmalıdır." });
            var subscription = await db.Subscriptions.IgnoreQueryFilters().Where(x => x.TenantId == businessId).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (subscription is null) return Results.NotFound();
            if (subscription.Status == SubscriptionStatus.Active) return Results.Conflict(new { message = "Abonelik zaten aktif." });
            if (subscription.Status == SubscriptionStatus.Cancelled) return Results.Conflict(new { message = "İptal edilmiş abonelik aktifleştirilemez; önce işletmeyi yeniden açın." });
            var before = subscription.Status.ToString();
            subscription.Status = SubscriptionStatus.Active;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = businessId, UserId = UserId(actor), EntityType = "Subscription", EntityId = subscription.Id,
                FieldName = "ManualActivation", BeforeValue = before, AfterValue = "Active", Reason = reason
            });
            await db.SaveChangesAsync();
            stream.Publish(new RealtimeEvent("subscription", TenantId: businessId, Platform: true));
            return Results.Ok(new { subscription.Id, status = subscription.Status.ToString() });
        });

        platform.MapGet("/businesses/{businessId:guid}/users", async (Guid businessId, AppDbContext db, PasswordVaultService vault) =>
        {
            if (!await db.Businesses.AnyAsync(x => x.Id == businessId)) return Results.NotFound();
            var memberships = await db.Memberships.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == businessId).OrderBy(x => x.CreatedAt).ToListAsync();
            var userIds = memberships.Select(x => x.UserId).Distinct().ToList();
            var users = await db.Users.AsNoTracking().Where(x => userIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
            var secretUserIds = await db.AccountPasswordSecrets.AsNoTracking()
                .Where(x => userIds.Contains(x.UserId)).Select(x => x.UserId).ToListAsync();

            return Results.Ok(memberships.Where(x => users.ContainsKey(x.UserId)).Select(m =>
            {
                var user = users[m.UserId];
                return new
                {
                    userId = user.Id,
                    user.DisplayName,
                    user.Email,
                    role = m.Role,
                    m.JobTitle,
                    m.IsActive,
                    joinedAt = m.CreatedAt,
                    hasStoredPassword = secretUserIds.Contains(user.Id),
                    passwordRevealEnabled = vault.Enabled,
                    mfaEnabled = user.MfaEnabled,
                    lockedUntil = user.LockoutEnd,
                    user.IsPlatformOwner
                };
            }));
        });

        platform.MapPost("/businesses/{businessId:guid}/users", async (Guid businessId, PlatformUserRequest request, AppDbContext db, PasswordVaultService vault, ClaimsPrincipal actor) =>
        {
            if (!await db.Businesses.AnyAsync(x => x.Id == businessId)) return Results.NotFound();
            var firstName = request.FirstName?.Trim();
            var lastName = request.LastName?.Trim();
            var email = AuthEndpoints.NormalizeEmail(request.Email ?? "");
            var role = request.Role?.Trim() ?? "";
            if (string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(lastName) || !AuthEndpoints.IsValidEmail(email) || !Roles.Contains(role))
                return Results.BadRequest(new { message = "Ad, soyad, geçerli e-posta ve geçerli bir rol gerekli." });
            if (firstName.Length > 80 || lastName.Length > 80 || (request.JobTitle?.Trim().Length ?? 0) > 80)
                return Results.BadRequest(new { message = "Ad, soyad veya meslek unvanı çok uzun." });
            if (!string.IsNullOrWhiteSpace(request.JobTitle) && !TeamEndpoints.JobTitles.Contains(request.JobTitle.Trim()))
                return Results.BadRequest(new { message = "Meslek unvanı geçersiz." });

            var existingMember = await db.Memberships.IgnoreQueryFilters()
                .AnyAsync(x => x.TenantId == businessId && db.Users.Any(u => u.Id == x.UserId && u.Email == email));
            if (existingMember) return Results.Conflict(new { message = "Bu e-posta işletmede zaten bir üyeye ait." });

            var subscription = await db.Subscriptions.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == businessId).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (SubscriptionPlans.MaxUsersFor(subscription?.PlanCode) is int maxUsers)
            {
                var activeUsers = await db.Memberships.IgnoreQueryFilters().CountAsync(x => x.TenantId == businessId && x.IsActive);
                if (activeUsers >= maxUsers)
                    return Results.Conflict(new { message = $"{SubscriptionPlans.NameOf(subscription?.PlanCode) ?? "Mevcut"} planı en fazla {maxUsers} kullanıcıya izin veriyor. Önce işletmenin planını yükseltin." });
            }

            var actorId = UserId(actor);
            var user = await db.Users.SingleOrDefaultAsync(x => x.Email == email);
            string? password = null;
            var existingAccount = user is not null;
            if (user is null)
            {
                user = new UserAccount { Email = email, FirstName = firstName, LastName = lastName };
                password = SecurePassword.Generate();
                AccountProvisioning.SetPassword(user, password, db, vault, actorId);
                db.Users.Add(user);
            }

            db.Memberships.Add(new Membership
            {
                TenantId = businessId,
                UserId = user.Id,
                Role = role,
                JobTitle = string.IsNullOrWhiteSpace(request.JobTitle) ? null : request.JobTitle.Trim()
            });
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = businessId,
                UserId = actorId,
                EntityType = "User",
                EntityId = user.Id,
                FieldName = "Provisioned",
                AfterValue = email,
                Reason = existingAccount ? "Mevcut hesaba platform sahibi tarafından işletme üyeliği eklendi." : "Platform sahibi tarafından işletme kullanıcısı oluşturuldu."
            });
            await db.SaveChangesAsync();

            return Results.Created($"/api/v1/platform/businesses/{businessId}/users/{user.Id}", new
            {
                user = new { user.Id, user.DisplayName, user.Email, role },
                password,
                existingAccount,
                hasStoredPassword = await db.AccountPasswordSecrets.AnyAsync(x => x.UserId == user.Id),
                message = existingAccount
                    ? "Hesap zaten vardı; üyelik eklendi. Parolayı bilmiyorsanız sıfırlayabilirsiniz."
                    : "Kullanıcı oluşturuldu. Bu parolayı güvenli bir kanaldan iletin."
            });
        });

        platform.MapPost("/users/{userId:guid}/password/reveal", async (Guid userId, PasswordActionRequest request, AppDbContext db, PasswordVaultService vault, ClaimsPrincipal actor) =>
        {
            var reason = request.Reason?.Trim();
            if (reason is not { Length: >= 10 and <= 500 })
                return Results.BadRequest(new { message = "İşlem gerekçesi 10–500 karakter olmalıdır." });
            if (!vault.Enabled)
                return Results.Json(new
                {
                    message = "Parola görüntüleme bu kurulumda kapalı. Kullanıcı için parola sıfırlama akışını kullanın."
                }, statusCode: StatusCodes.Status403Forbidden);
            var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(x => x.Id == userId);
            if (user is null) return Results.NotFound();
            if (user.IsPlatformOwner && UserId(actor) != user.Id)
                return Results.Json(new { message = "Başka bir platform yöneticisinin parolası görüntülenemez." }, statusCode: StatusCodes.Status403Forbidden);
            var secret = await db.AccountPasswordSecrets.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == userId);
            if (secret is null || !vault.TryUnprotect(secret.ProtectedPassword, out var password))
                return Results.Conflict(new { code = "password_not_stored", message = "Bu hesabın parolası kasada yok (eski hesap veya anahtar kaybı). Parolayı sıfırlayın." });

            db.AuditEvents.Add(new AuditEvent
            {
                UserId = UserId(actor),
                EntityType = "User",
                EntityId = userId,
                FieldName = "PasswordRevealed",
                Reason = reason
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { password, updatedAt = secret.UpdatedAt, message = "Parola görüntülendi. Bu işlem denetim kaydına yazıldı." });
        });

        platform.MapPost("/users/{userId:guid}/password/reset", async (Guid userId, AppDbContext db, PasswordVaultService vault, ClaimsPrincipal actor) =>
        {
            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == userId);
            if (user is null) return Results.NotFound();
            if (user.IsPlatformOwner && UserId(actor) != user.Id)
                return Results.Json(new { message = "Başka bir platform yöneticisinin parolası sıfırlanamaz." }, statusCode: StatusCodes.Status403Forbidden);
            var password = SecurePassword.Generate();
            var actorId = UserId(actor);
            var secret = await db.AccountPasswordSecrets.SingleOrDefaultAsync(x => x.UserId == userId);
            AccountProvisioning.SetPassword(user, password, db, vault, actorId, secret);
            db.AuditEvents.Add(new AuditEvent
            {
                UserId = actorId,
                EntityType = "User",
                EntityId = userId,
                FieldName = "PasswordReset",
                Reason = "Platform sahibi tarafından parola sıfırlandı; açık oturumlar geçersiz kılındı."
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { password, message = "Parola yenilendi. Kullanıcının açık oturumları kapatıldı." });
        });

        // Recovery path when an owner loses their authenticator and recovery codes.
        // This is audited and deliberately does not require the old TOTP code.
        platform.MapPost("/users/{userId:guid}/mfa/reset", async (Guid userId, AppDbContext db, ClaimsPrincipal actor, CancellationToken cancellationToken) =>
        {
            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, cancellationToken);
            if (user is null) return Results.NotFound();
            if (user.IsPlatformOwner && UserId(actor) != user.Id)
                return Results.Json(new { message = "Başka bir platform yöneticisinin MFA ayarı sıfırlanamaz." }, statusCode: StatusCodes.Status403Forbidden);
            if (!user.MfaEnabled && user.TotpSecretProtected is null && user.LockoutEnd is null)
                return Results.Conflict(new { message = "Bu hesapta sıfırlanacak MFA veya kilit kaydı yok." });

            await MfaService.ResetMfaAsync(user, db, cancellationToken);
            db.AuditEvents.Add(new AuditEvent
            {
                UserId = UserId(actor),
                EntityType = "User",
                EntityId = userId,
                FieldName = "MfaReset",
                Reason = "Platform sahibi tarafından MFA ve hesap kilidi sıfırlandı; açık oturumlar geçersiz kılındı."
            });
            await db.SaveChangesAsync(cancellationToken);
            return Results.Ok(new
            {
                message = "MFA sıfırlandı. Kullanıcı bir sonraki girişinde yeniden kurulum yapacak."
            });
        });

        platform.MapPost("/users/{userId:guid}/support-login", async (Guid userId, SupportLoginRequest request, AppDbContext db, HttpContext http, ClaimsPrincipal actor) =>
        {
            var reason = request.Reason?.Trim();
            if (reason is not { Length: >= 10 and <= 500 })
                return Results.BadRequest(new { message = "Destek girişi için 10–500 karakterlik bir gerekçe girin." });
            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == userId);
            if (user is null) return Results.NotFound();
            if (user.IsPlatformOwner) return Results.BadRequest(new { message = "Platform yöneticisi hesabıyla destek girişi yapılamaz." });
            var membership = await db.Memberships.IgnoreQueryFilters()
                .SingleOrDefaultAsync(x => x.TenantId == request.TenantId && x.UserId == userId && x.IsActive);
            if (membership is null) return Results.BadRequest(new { message = "Kullanıcının bu işletmede etkin üyeliği yok." });
            var actorId = UserId(actor);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = request.TenantId,
                UserId = actorId,
                EntityType = "User",
                EntityId = userId,
                FieldName = "SupportLogin",
                AfterValue = user.Email,
                Reason = $"Platform sahibi destek amacıyla işletme hesabına giriş yaptı. Gerekçe: {reason}"
            });
            await db.SaveChangesAsync();
            // Preserve the operator's own principal so logout can return to the platform panel
            // (or, for a future support-team role, to that member's account).
            await http.SignInAsync("support-return", http.User);
            await AuthEndpoints.SignIn(http, user, "Shop", request.TenantId, membership.Role, supportActorId: actorId, clearSupportReturn: false, supportReason: reason);
            return Results.Ok(new { ok = true, redirect = "/", message = "Destek oturumu açıldı. Platform paneline dönmek için çıkış yapın." });
        });
    }

    private static string? ValidatePlanFields(ServicePlanRequest request, out List<string> features)
    {
        features = (request.Features ?? []).Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => x.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > 80) return "Plan adı 1–80 karakter olmalıdır.";
        if (request.MonthlyPrice < 0 || request.YearlyPrice < 0) return "Fiyatlar negatif olamaz.";
        if (request.MaxUsers is < 1 or > 10_000) return "Kullanıcı limiti 1–10.000 arasında olmalı veya boş bırakılmalı.";
        if ((request.Description?.Trim().Length ?? 0) > 300) return "Açıklama en fazla 300 karakter olabilir.";
        if (features.Any(x => !SubscriptionPlans.KnownFeatures.Contains(x, StringComparer.OrdinalIgnoreCase))) return "Bilinmeyen bir plan özelliği gönderildi.";
        return null;
    }

    private static Guid UserId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private static string? PlanName(string? code) => SubscriptionPlans.NameOf(code);

    private static IQueryable<AuditEvent> BuildAuditQuery(AppDbContext db, Guid? tenantId, string? entityType, string? actor, string? reason, DateOnly? from, DateOnly? to)
    {
        var query = db.AuditEvents.AsNoTracking().AsQueryable();
        if (tenantId is Guid businessId) query = query.Where(x => x.TenantId == businessId);
        if (!string.IsNullOrWhiteSpace(entityType)) query = query.Where(x => x.EntityType == entityType.Trim());
        if (!string.IsNullOrWhiteSpace(reason))
        {
            var reasonValue = reason.Trim().ToLower();
            query = query.Where(x => x.Reason.ToLower().Contains(reasonValue));
        }
        if (!string.IsNullOrWhiteSpace(actor))
        {
            var value = actor.Trim().ToLower();
            var userIds = db.Users.Where(user => user.Email.ToLower().Contains(value)
                || user.FirstName.ToLower().Contains(value) || user.LastName.ToLower().Contains(value)).Select(user => user.Id);
            query = query.Where(x => x.UserId != null && userIds.Contains(x.UserId.Value));
        }
        if (from is DateOnly start) { var startAt = LocalStart(start); query = query.Where(x => x.ChangedAt >= startAt); }
        if (to is DateOnly end) { var endAt = LocalStart(end.AddDays(1)); query = query.Where(x => x.ChangedAt < endAt); }
        return query;
    }

    private static async Task<List<AuditRowDto>> MapAuditRowsAsync(AppDbContext db, List<AuditEvent> events)
    {
        var businessIds = events.Where(x => x.TenantId.HasValue).Select(x => x.TenantId!.Value).Distinct().ToList();
        var businesses = await db.Businesses.AsNoTracking().Where(x => businessIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
        var userIds = events.Where(x => x.UserId.HasValue).Select(x => x.UserId!.Value).Distinct().ToList();
        var users = await db.Users.AsNoTracking().Where(x => userIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.DisplayName);
        return events.Select(e => new AuditRowDto(e.Id, e.TenantId,
            e.TenantId is Guid tenant ? businesses.GetValueOrDefault(tenant) : null,
            e.UserId, e.UserId is Guid user ? users.GetValueOrDefault(user) : null,
            e.EntityType, e.EntityId, e.FieldName, e.BeforeValue, e.AfterValue, e.Reason, e.ChangedAt)).ToList();
    }

    private static string CsvValue(string? value)
    {
        var text = value ?? "";
        return text.Contains(';') || text.Contains('"') || text.Contains('\n') || text.Contains('\r')
            ? $"\"{text.Replace("\"", "\"\"")}\""
            : text;
    }

    private static DateTimeOffset LocalStart(DateOnly date)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");
        var local = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        return new DateTimeOffset(local, zone.GetUtcOffset(local)).ToUniversalTime();
    }
}

public sealed record AuditRowDto(Guid Id, Guid? TenantId, string? TenantName, Guid? UserId, string? UserName, string EntityType, Guid EntityId, string FieldName, string? BeforeValue, string? AfterValue, string Reason, DateTimeOffset ChangedAt);
public sealed record PasswordActionRequest(string? Reason);
public sealed record ServicePlanRequest(string? Name, decimal MonthlyPrice, decimal YearlyPrice, string? Description, List<string>? Features, int? MaxUsers, bool IsActive, string? Code = null, int? SortOrder = null);
public sealed record PlatformSubscriptionRequest(string? PlanCode, string? BillingCycle, decimal? PeriodPrice, DateTimeOffset? TrialEndsAt, string? Reason);
public sealed record PlatformBusinessStatusRequest(string? Status, string? Reason);
public sealed record PlatformActionRequest(string? Reason);
public sealed record PlatformInvoiceDto(Guid Id, Guid TenantId, string? TenantName, string Number, string PlanCode, string? PlanName,
    decimal Amount, string Currency, string Status, DateTimeOffset IssuedAt, DateTimeOffset DueAt,
    Guid? PaymentId, string? PaymentStatus, DateTimeOffset? PaidAt);

public sealed record PlatformBusinessRequest(
    string? Name,
    string? Slug,
    string? City,
    string? District,
    string? AddressLine,
    string? PostalCode,
    string? Phone,
    string? OwnerFirstName,
    string? OwnerLastName,
    string? OwnerEmail,
    string? PlanCode = null,
    string? BillingCycle = null,
    decimal? MonthlyPrice = null,
    int? TrialDays = null);

public sealed record PlatformUserRequest(string? FirstName, string? LastName, string? Email, string? Role, string? JobTitle);
public sealed record SupportLoginRequest(Guid TenantId, string? Reason = null);
