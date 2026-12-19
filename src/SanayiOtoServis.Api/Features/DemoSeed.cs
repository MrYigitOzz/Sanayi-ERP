using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Creates three ready-to-use demo businesses (Starter / Professional / Enterprise) and a
/// demo platform administrator. Runs automatically in Development; DEMO_SEED=0 disables it.
/// It is a no-op in production unless DEMO_SEED=1 is set explicitly.
/// Credentials are documented in the README.
/// </summary>
public static class DemoSeed
{
    public const string PlatformEmail = "platform.demo@servis360.test";
    public const string PlatformPassword = "DemoPlatform!2026";

    private sealed record Demo(string Slug, string BusinessName, string PlanCode, string OwnerEmail, string OwnerPassword,
        string OwnerFirstName, string OwnerLastName, string Phone);

    private static readonly Demo[] Demos =
    [
        new("demo-starter", "Demo Başlangıç Oto Servis", "starter", "demo.starter@servis360.test", "DemoStarter!2026", "Ahmet", "Yılmaz", "0262 111 11 11"),
        new("demo-professional", "Demo Profesyonel Oto Servis", "professional", "demo.professional@servis360.test", "DemoProfessional!2026", "Mehmet", "Demir", "0262 222 22 22"),
        new("demo-enterprise", "Demo Kurumsal Oto Servis", "enterprise", "demo.enterprise@servis360.test", "DemoEnterprise!2026", "Ayşe", "Kaya", "0262 333 33 33")
    ];

    public static async Task SeedAsync(IServiceProvider services, IHostEnvironment environment, IConfiguration configuration, ILogger logger, CancellationToken cancellationToken = default)
    {
        var configured = configuration["DEMO_SEED"];
        var explicitOn = string.Equals(configured, "1", StringComparison.OrdinalIgnoreCase) || string.Equals(configured, "true", StringComparison.OrdinalIgnoreCase);
        var explicitOff = string.Equals(configured, "0", StringComparison.OrdinalIgnoreCase) || string.Equals(configured, "false", StringComparison.OrdinalIgnoreCase);
        var enabled = explicitOn || (!explicitOff && environment.IsDevelopment());
        if (!enabled) return;
        if (!environment.IsDevelopment() && !explicitOn)
        {
            logger.LogWarning("Demo hesap seed'i yalnızca Development ortamında (veya açıkça DEMO_SEED=1 verilerek) çalışır.");
            return;
        }

        var db = services.GetRequiredService<AppDbContext>();
        var vault = services.GetRequiredService<PasswordVaultService>();
        var now = DateTimeOffset.UtcNow;

        foreach (var demo in Demos)
        {
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Slug == demo.Slug, cancellationToken);
            if (business is null)
            {
                business = new Business { Slug = demo.Slug };
                db.Businesses.Add(business);
            }
            business.Name = demo.BusinessName;
            business.City = "Kocaeli";
            business.District = "Gebze";
            business.AddressLine = "Cumhuriyet Mahallesi İstiklal Caddesi";
            business.PostalCode = "41400";
            business.Phone = demo.Phone;

            var subscription = await db.Subscriptions.IgnoreQueryFilters()
                .Where(x => x.TenantId == business.Id)
                .OrderByDescending(x => x.CreatedAt)
                .FirstOrDefaultAsync(cancellationToken);
            if (subscription is null)
            {
                subscription = new Subscription { TenantId = business.Id };
                db.Subscriptions.Add(subscription);
            }
            subscription.PlanCode = demo.PlanCode;
            subscription.BillingCycle = "Monthly";
            subscription.BaseMonthlyPrice = SubscriptionPlans.PriceFor(demo.PlanCode, "Monthly");
            // Demo accounts are active with a 100% demo discount: no invoice is ever produced,
            // so they never fall into payment-required or read-only states.
            subscription.MonthlyPrice = 0;
            subscription.Currency = "TRY";
            subscription.Status = SubscriptionStatus.Active;
            subscription.TrialStartsAt = now.AddDays(-30);
            subscription.TrialEndsAt = now;
            subscription.CancelledAt = null;
            subscription.PendingPlanCode = null;
            subscription.PendingBillingCycle = null;
            subscription.PendingBaseMonthlyPrice = null;
            subscription.PendingMonthlyPrice = null;
            subscription.PendingEffectiveOn = null;

            var owner = await UpsertUserAsync(db, demo.OwnerEmail, demo.OwnerFirstName, demo.OwnerLastName, demo.OwnerPassword, vault, cancellationToken);
            await UpsertMembershipAsync(db, business.Id, owner.Id, "Owner", "ServiceManager", cancellationToken);
        }

        var platform = await UpsertUserAsync(db, PlatformEmail, "Demo", "Platform", PlatformPassword, vault, cancellationToken);
        platform.IsPlatformOwner = true;
        await db.SaveChangesAsync(cancellationToken);
        logger.LogInformation("Demo hesapları hazır: {Count} işletme ve platform yöneticisi ({PlatformEmail}).", Demos.Length, PlatformEmail);
    }

    private static async Task<UserAccount> UpsertUserAsync(AppDbContext db, string email, string firstName, string lastName, string password, PasswordVaultService vault, CancellationToken cancellationToken)
    {
        var user = await db.Users.SingleOrDefaultAsync(x => x.Email == email, cancellationToken);
        if (user is null)
        {
            user = new UserAccount { Email = email };
            db.Users.Add(user);
        }
        user.FirstName = firstName;
        user.LastName = lastName;
        user.FailedLoginCount = 0;
        user.LockoutEnd = null;
        var secret = await db.AccountPasswordSecrets.FirstOrDefaultAsync(x => x.UserId == user.Id, cancellationToken);
        AccountProvisioning.SetPassword(user, password, db, vault, null, secret);
        return user;
    }

    private static async Task UpsertMembershipAsync(AppDbContext db, Guid tenantId, Guid userId, string role, string jobTitle, CancellationToken cancellationToken)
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
