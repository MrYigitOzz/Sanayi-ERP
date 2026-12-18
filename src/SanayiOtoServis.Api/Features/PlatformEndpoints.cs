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

        // Audit records live in the AuditEvents table. Platform owners can inspect them here
        // without needing direct database access; tenant filtering keeps the list readable.
        platform.MapGet("/audit", async (Guid? tenantId, string? entityType, int? limit, AppDbContext db) =>
        {
            var take = Math.Clamp(limit ?? 120, 1, 250);
            var query = db.AuditEvents.AsNoTracking().AsQueryable();
            if (tenantId is Guid businessId) query = query.Where(x => x.TenantId == businessId);
            if (!string.IsNullOrWhiteSpace(entityType)) query = query.Where(x => x.EntityType == entityType);
            var events = await query.OrderByDescending(x => x.ChangedAt).Take(take).ToListAsync();
            var businessIds = events.Where(x => x.TenantId.HasValue).Select(x => x.TenantId!.Value).Distinct().ToList();
            var businesses = await db.Businesses.AsNoTracking().Where(x => businessIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            var userIds = events.Where(x => x.UserId.HasValue).Select(x => x.UserId!.Value).Distinct().ToList();
            var users = await db.Users.AsNoTracking().Where(x => userIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.DisplayName);
            return Results.Ok(events.Select(e => new
            {
                e.Id,
                e.TenantId,
                tenantName = e.TenantId is Guid tenant ? businesses.GetValueOrDefault(tenant) : null,
                e.UserId,
                userName = e.UserId is Guid user ? users.GetValueOrDefault(user) : null,
                e.EntityType,
                e.EntityId,
                e.FieldName,
                e.BeforeValue,
                e.AfterValue,
                e.Reason,
                e.ChangedAt
            }));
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

            return Results.Ok(businesses.Select(business =>
            {
                var owners = memberships.Where(x => x.TenantId == business.Id && x.Role == "Owner").ToList();
                var owner = owners.Select(x => users.GetValueOrDefault(x.UserId)).FirstOrDefault(x => x is not null);
                var subscription = subscriptions.FirstOrDefault(x => x.TenantId == business.Id);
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

        platform.MapPost("/users/{userId:guid}/password/reveal", async (Guid userId, AppDbContext db, PasswordVaultService vault, ClaimsPrincipal actor) =>
        {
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
                Reason = "Platform sahibi tarafından hesap parolası görüntülendi."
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
                Reason = "Platform sahibi destek amacıyla işletme hesabına giriş yaptı."
            });
            await db.SaveChangesAsync();
            // Preserve the operator's own principal so logout can return to the platform panel
            // (or, for a future support-team role, to that member's account).
            await http.SignInAsync("support-return", http.User);
            await AuthEndpoints.SignIn(http, user, "Shop", request.TenantId, membership.Role, supportActorId: actorId, clearSupportReturn: false);
            return Results.Ok(new { ok = true, redirect = "/", message = "Destek oturumu açıldı. Platform paneline dönmek için çıkış yapın." });
        });
    }

    private static Guid UserId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private static string? PlanName(string? code) => SubscriptionPlans.NameOf(code);
}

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
public sealed record SupportLoginRequest(Guid TenantId);
