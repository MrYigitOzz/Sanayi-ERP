using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class ProfileEndpoints
{
    public static void MapProfileEndpoints(this RouteGroupBuilder api)
    {
        var account = api.MapGroup("/account").RequireAuthorization();

        account.MapGet("/profile", async (ClaimsPrincipal user, AppDbContext db, TenantScope scope, CancellationToken ct) =>
        {
            if (!Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Results.Unauthorized();
            var profile = await db.Users.AsNoTracking().Where(x => x.Id == userId)
                .Select(x => new { x.Id, x.FirstName, x.LastName, x.Email, x.CreatedAt }).SingleOrDefaultAsync(ct);
            if (profile is null) return Results.NotFound();
            var displayName = $"{profile.FirstName} {profile.LastName}".Trim();

            var appRole = user.FindFirstValue("app_role");
            if (appRole == "Portal")
                return Results.Ok(new AccountProfileDto(profile.Id, profile.FirstName, profile.LastName, displayName, profile.Email, "Portal", null, null, null, null, null, null, null, null, null, null));
            if (appRole == "PlatformOwner")
                return Results.Ok(new AccountProfileDto(profile.Id, profile.FirstName, profile.LastName, displayName, profile.Email, "PlatformOwner", null, null, null, null, null, null, null, null, null, null));
            if (appRole != "Shop" || scope.TenantId is not Guid tenantId) return Results.Forbid();

            var membershipRole = user.FindFirstValue("membership_role") ?? "Advisor";
            var business = await db.Businesses.AsNoTracking().Where(x => x.Id == tenantId)
                .Select(x => new { x.Name, x.Slug, x.Phone, x.City, x.District, x.AddressLine, x.PostalCode, x.PurchaseApprovalLimit }).SingleOrDefaultAsync(ct);
            if (business is null) return Results.NotFound();
            var subscription = await db.Subscriptions.AsNoTracking().Where(x => x.TenantId == tenantId).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync(ct);
            return Results.Ok(new AccountProfileDto(profile.Id, profile.FirstName, profile.LastName, displayName, profile.Email, "Shop", membershipRole,
                business.Name, business.Slug, business.Phone, business.City, business.District, business.AddressLine, business.PostalCode,
                subscription?.Status.ToString(), subscription is null ? null : new AccountSubscriptionDto(
                    subscription.Status.ToString(), subscription.MonthlyPrice, subscription.Currency, subscription.TrialEndsAt,
                    subscription.PlanCode, SubscriptionPlans.NameOf(subscription.PlanCode), subscription.BaseMonthlyPrice, subscription.BillingCycle),
                business.PurchaseApprovalLimit));
        });

        account.MapPatch("/profile", async (AccountProfileUpdateRequest request, ClaimsPrincipal user, AppDbContext db, TenantScope scope, CancellationToken ct) =>
        {
            if (!Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Results.Unauthorized();
            var isPortal = user.FindFirstValue("app_role") == "Portal";
            var isPlatform = user.FindFirstValue("app_role") == "PlatformOwner";
            if (!isPortal && !isPlatform && (user.FindFirstValue("app_role") != "Shop" || scope.TenantId is null)) return Results.Forbid();
            var firstName = request.FirstName?.Trim();
            var lastName = request.LastName?.Trim();
            if (string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(lastName) || firstName.Length > 80 || lastName.Length > 80)
                return Results.BadRequest(new { message = "Ad ve soyad 1–80 karakter olmalıdır." });
            if ((request.BusinessName?.Trim().Length ?? 0) > 160 || (request.Phone?.Trim().Length ?? 0) > 32
                || (request.BusinessCity?.Trim().Length ?? 0) > 80 || (request.BusinessDistrict?.Trim().Length ?? 0) > 80
                || (request.BusinessAddress?.Trim().Length ?? 0) > 300 || (request.BusinessPostalCode?.Trim().Length ?? 0) > 10)
                return Results.BadRequest(new { message = "İşletme bilgileri izin verilen uzunluğu aşıyor." });

            var account = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, ct);
            if (account is null) return Results.NotFound();
            account.FirstName = firstName;
            account.LastName = lastName;
            if (isPortal)
            {
                if (request.BusinessName is not null || request.Phone is not null || request.BusinessCity is not null || request.BusinessDistrict is not null || request.BusinessAddress is not null || request.BusinessPostalCode is not null)
                    return Results.BadRequest(new { message = "Araç sahibi hesabında yalnızca ad ve soyad düzenlenebilir." });
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { firstName = account.FirstName, lastName = account.LastName, displayName = account.DisplayName, email = account.Email });
            }
            if (isPlatform)
            {
                if (request.BusinessName is not null || request.Phone is not null || request.BusinessCity is not null || request.BusinessDistrict is not null || request.BusinessAddress is not null || request.BusinessPostalCode is not null)
                    return Results.BadRequest(new { message = "Platform hesabında işletme bilgileri düzenlenemez." });
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { firstName = account.FirstName, lastName = account.LastName, displayName = account.DisplayName, email = account.Email });
            }

            var tenantId = scope.TenantId!.Value;
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == tenantId, ct);
            var membership = await db.Memberships.SingleOrDefaultAsync(x => x.UserId == userId && x.TenantId == tenantId && x.IsActive, ct);
            if (business is null || membership is null) return Results.NotFound();
            var mayEditBusiness = membership.Role is "Owner" or "Manager";
            var touchesBusiness = request.BusinessName is not null || request.Phone is not null || request.BusinessCity is not null
                || request.BusinessDistrict is not null || request.BusinessAddress is not null || request.BusinessPostalCode is not null
                || request.PurchaseApprovalLimit is not null;
            if (!mayEditBusiness && touchesBusiness) return Results.Forbid();
            if (request.PurchaseApprovalLimit is < 0 or > 100_000_000)
                return Results.BadRequest(new { message = "Satın alma onay limiti 0–100.000.000 arasında olmalıdır." });
            if (mayEditBusiness)
            {
                if (request.BusinessName is not null)
                {
                    if (string.IsNullOrWhiteSpace(request.BusinessName)) return Results.BadRequest(new { message = "İşletme adı boş bırakılamaz." });
                    business.Name = request.BusinessName.Trim();
                }
                if (request.Phone is not null) business.Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();
                if (request.BusinessCity is not null)
                {
                    if (string.IsNullOrWhiteSpace(request.BusinessCity)) return Results.BadRequest(new { message = "İl boş bırakılamaz." });
                    business.City = request.BusinessCity.Trim();
                }
                if (request.BusinessDistrict is not null)
                {
                    if (string.IsNullOrWhiteSpace(request.BusinessDistrict)) return Results.BadRequest(new { message = "İlçe boş bırakılamaz." });
                    business.District = request.BusinessDistrict.Trim();
                }
                if (request.BusinessAddress is not null)
                {
                    if (string.IsNullOrWhiteSpace(request.BusinessAddress)) return Results.BadRequest(new { message = "Açık adres boş bırakılamaz." });
                    business.AddressLine = request.BusinessAddress.Trim();
                }
                if (request.BusinessPostalCode is not null)
                    business.PostalCode = string.IsNullOrWhiteSpace(request.BusinessPostalCode) ? null : request.BusinessPostalCode.Trim();
                if (request.PurchaseApprovalLimit is decimal approvalLimit)
                    business.PurchaseApprovalLimit = approvalLimit;
            }

            await db.SaveChangesAsync(ct);
            return Results.Ok(new
            {
                firstName = account.FirstName, lastName = account.LastName, displayName = account.DisplayName, email = account.Email,
                membershipRole = membership.Role, businessName = business.Name, businessSlug = business.Slug, phone = business.Phone,
                businessCity = business.City, businessDistrict = business.District, businessAddress = business.AddressLine, businessPostalCode = business.PostalCode,
                purchaseApprovalLimit = business.PurchaseApprovalLimit
            });
        });
    }
}

public sealed record AccountProfileDto(Guid UserId, string FirstName, string LastName, string DisplayName, string Email, string AppRole, string? MembershipRole,
    string? BusinessName, string? BusinessSlug, string? BusinessPhone, string? BusinessCity, string? BusinessDistrict, string? BusinessAddress, string? BusinessPostalCode,
    string? SubscriptionStatus, AccountSubscriptionDto? Subscription, decimal PurchaseApprovalLimit = 0);
public sealed record AccountSubscriptionDto(string Status, decimal MonthlyPrice, string Currency, DateTimeOffset TrialEndsAt, string PlanCode = "starter", string? PlanName = null, decimal BaseMonthlyPrice = 0, string BillingCycle = "Monthly");
public sealed record AccountProfileUpdateRequest(string? FirstName, string? LastName, string? BusinessName, string? Phone,
    string? BusinessCity, string? BusinessDistrict, string? BusinessAddress, string? BusinessPostalCode, decimal? PurchaseApprovalLimit = null);
