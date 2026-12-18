using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Deterministic tenant and accounts for Playwright end-to-end tests. It only runs when
/// E2E_SEED=1 and the API environment is Development; production startup ignores it even
/// if the flag is set by mistake. Credentials below are test-only and must never be used
/// for a real business.
/// </summary>
public static class E2eSeed
{
    public const string BusinessSlug = "e2e-servis";
    public const string OwnerEmail = "e2e.owner@servis360.test";
    public const string OwnerPassword = "E2eOwner!2026#Test";
    public const string TechnicianEmail = "e2e.tech@servis360.test";
    public const string TechnicianPassword = "E2eTech!2026#Test";

    // RFC 6238 test secret. The Playwright helper computes codes from the same value.
    public const string OwnerTotpSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

    public static async Task SeedAsync(
        IServiceProvider services,
        IHostEnvironment environment,
        IConfiguration configuration,
        ILogger logger,
        CancellationToken cancellationToken = default)
    {
        var enabled = string.Equals(configuration["E2E_SEED"], "1", StringComparison.OrdinalIgnoreCase)
            || string.Equals(configuration["E2E_SEED"], "true", StringComparison.OrdinalIgnoreCase);
        if (!enabled) return;

        if (!environment.IsDevelopment())
        {
            logger.LogWarning("E2E_SEED yalnızca Development ortamında çalışır; test verisi oluşturulmadı.");
            return;
        }

        var db = services.GetRequiredService<AppDbContext>();
        var vault = services.GetRequiredService<PasswordVaultService>();
        var secrets = services.GetRequiredService<MfaSecretProtector>();
        var now = DateTimeOffset.UtcNow;

        var business = await db.Businesses.SingleOrDefaultAsync(x => x.Slug == BusinessSlug, cancellationToken);
        if (business is null)
        {
            business = new Business
            {
                Name = "E2E Test Servis",
                Slug = BusinessSlug,
                City = "İstanbul",
                District = "Esenyurt",
                AddressLine = "E2E test adresi",
                Phone = "0212 000 00 00"
            };
            db.Businesses.Add(business);
        }
        else
        {
            business.Name = "E2E Test Servis";
            business.City = "İstanbul";
            business.District = "Esenyurt";
            business.AddressLine = "E2E test adresi";
            business.Phone = "0212 000 00 00";
        }

        var subscription = await db.Subscriptions.IgnoreQueryFilters()
            .Where(x => x.TenantId == business.Id)
            .OrderByDescending(x => x.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);
        if (subscription is null)
        {
            db.Subscriptions.Add(new Subscription
            {
                TenantId = business.Id,
                PlanCode = "professional",
                BillingCycle = "Monthly",
                BaseMonthlyPrice = 2990m,
                MonthlyPrice = 2990m,
                Currency = "TRY",
                Status = SubscriptionStatus.Active,
                TrialStartsAt = now,
                TrialEndsAt = now.AddDays(30)
            });
        }
        else
        {
            subscription.PlanCode = "professional";
            subscription.BillingCycle = "Monthly";
            subscription.BaseMonthlyPrice = 2990m;
            subscription.MonthlyPrice = 2990m;
            subscription.Currency = "TRY";
            subscription.PendingPlanCode = null;
            subscription.PendingBillingCycle = null;
            subscription.CancelledAt = null;
            if (subscription.Status is SubscriptionStatus.Cancelled or SubscriptionStatus.ReadOnly or SubscriptionStatus.PastDue)
                subscription.Status = SubscriptionStatus.Active;
            if (subscription.TrialEndsAt < now) subscription.TrialEndsAt = now.AddDays(30);
        }

        var owner = await UpsertUserAsync(
            db, OwnerEmail, "E2E", "Owner", OwnerPassword, vault, cancellationToken);
        owner.MfaEnabled = true;
        owner.MfaEnabledAt = now;
        owner.TotpSecretProtected = secrets.Protect(OwnerTotpSecret);
        owner.LastTotpStep = null;
        db.MfaRecoveryCodes.RemoveRange(db.MfaRecoveryCodes.Where(x => x.UserId == owner.Id));

        var technician = await UpsertUserAsync(
            db, TechnicianEmail, "E2E", "Technician", TechnicianPassword, vault, cancellationToken);
        technician.MfaEnabled = false;
        technician.MfaEnabledAt = null;
        technician.TotpSecretProtected = null;
        technician.LastTotpStep = null;
        db.MfaRecoveryCodes.RemoveRange(db.MfaRecoveryCodes.Where(x => x.UserId == technician.Id));

        await UpsertMembershipAsync(db, business.Id, owner.Id, "Owner", "ServiceManager", cancellationToken);
        await UpsertMembershipAsync(db, business.Id, technician.Id, "Technician", "Mechanic", cancellationToken);

        await db.SaveChangesAsync(cancellationToken);
        logger.LogInformation("E2E test kiracısı hazır: {Slug} ({OwnerEmail}, {TechnicianEmail})",
            BusinessSlug, OwnerEmail, TechnicianEmail);
    }

    private static async Task<UserAccount> UpsertUserAsync(
        AppDbContext db,
        string email,
        string firstName,
        string lastName,
        string password,
        PasswordVaultService vault,
        CancellationToken cancellationToken)
    {
        var user = await db.Users.IgnoreQueryFilters()
            .SingleOrDefaultAsync(x => x.Email == email, cancellationToken);
        if (user is null)
        {
            user = new UserAccount { Email = email };
            db.Users.Add(user);
        }

        user.FirstName = firstName;
        user.LastName = lastName;
        user.IsPlatformOwner = false;
        user.FailedLoginCount = 0;
        user.LockoutEnd = null;
        var secret = await db.AccountPasswordSecrets
            .FirstOrDefaultAsync(x => x.UserId == user.Id, cancellationToken);
        AccountProvisioning.SetPassword(user, password, db, vault, null, secret);
        return user;
    }

    private static async Task UpsertMembershipAsync(
        AppDbContext db,
        Guid tenantId,
        Guid userId,
        string role,
        string jobTitle,
        CancellationToken cancellationToken)
    {
        var membership = await db.Memberships.IgnoreQueryFilters()
            .SingleOrDefaultAsync(x => x.TenantId == tenantId && x.UserId == userId, cancellationToken);
        if (membership is null)
        {
            membership = new Membership { TenantId = tenantId, UserId = userId };
            db.Memberships.Add(membership);
        }

        membership.Role = role;
        membership.JobTitle = jobTitle;
        membership.IsActive = true;
    }
}
