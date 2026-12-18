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
                .Select(x => new { x.Id, x.DisplayName, x.Email, x.CreatedAt }).SingleOrDefaultAsync(ct);
            if (profile is null) return Results.NotFound();

            var appRole = user.FindFirstValue("app_role");
            if (appRole == "Portal")
                return Results.Ok(new AccountProfileDto(profile.Id, profile.DisplayName, profile.Email, "Portal", null, null, null, null, null, null));
            if (appRole != "Shop" || scope.TenantId is not Guid tenantId) return Results.Forbid();

            var membershipRole = user.FindFirstValue("membership_role") ?? "Advisor";
            var business = await db.Businesses.AsNoTracking().Where(x => x.Id == tenantId)
                .Select(x => new { x.Name, x.Slug, x.Phone }).SingleOrDefaultAsync(ct);
            if (business is null) return Results.NotFound();
            var subscription = await db.Subscriptions.AsNoTracking().Where(x => x.TenantId == tenantId).OrderByDescending(x => x.CreatedAt)
                .Select(x => new { status = x.Status.ToString(), x.MonthlyPrice, x.Currency, x.TrialEndsAt }).FirstOrDefaultAsync(ct);
            return Results.Ok(new AccountProfileDto(profile.Id, profile.DisplayName, profile.Email, "Shop", membershipRole, business.Name, business.Slug, business.Phone,
                subscription?.status, subscription is null ? null : new AccountSubscriptionDto(subscription.status, subscription.MonthlyPrice, subscription.Currency, subscription.TrialEndsAt)));
        });

        account.MapPatch("/profile", async (AccountProfileUpdateRequest request, ClaimsPrincipal user, AppDbContext db, TenantScope scope, CancellationToken ct) =>
        {
            if (!Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Results.Unauthorized();
            var isPortal = user.FindFirstValue("app_role") == "Portal";
            if (!isPortal && (user.FindFirstValue("app_role") != "Shop" || scope.TenantId is null)) return Results.Forbid();
            var displayName = request.DisplayName?.Trim();
            if (string.IsNullOrWhiteSpace(displayName) || displayName.Length > 120)
                return Results.BadRequest(new { message = "Ad soyad 1–120 karakter olmalıdır." });
            if ((request.BusinessName?.Trim().Length ?? 0) > 160 || (request.Phone?.Trim().Length ?? 0) > 32)
                return Results.BadRequest(new { message = "İşletme adı en fazla 160, telefon en fazla 32 karakter olabilir." });

            var account = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, ct);
            if (account is null) return Results.NotFound();
            account.DisplayName = displayName;
            if (isPortal)
            {
                if (request.BusinessName is not null || request.Phone is not null) return Results.BadRequest(new { message = "Araç sahibi hesabında yalnızca görünen ad düzenlenebilir." });
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { displayName = account.DisplayName, email = account.Email });
            }

            var tenantId = scope.TenantId!.Value;
            var business = await db.Businesses.SingleOrDefaultAsync(x => x.Id == tenantId, ct);
            var membership = await db.Memberships.SingleOrDefaultAsync(x => x.UserId == userId && x.TenantId == tenantId && x.IsActive, ct);
            if (business is null || membership is null) return Results.NotFound();
            var mayEditBusiness = membership.Role is "Owner" or "Manager";
            if (!mayEditBusiness && (request.BusinessName is not null || request.Phone is not null)) return Results.Forbid();
            if (mayEditBusiness)
            {
                if (request.BusinessName is not null)
                {
                    if (string.IsNullOrWhiteSpace(request.BusinessName)) return Results.BadRequest(new { message = "İşletme adı boş bırakılamaz." });
                    business.Name = request.BusinessName.Trim();
                }
                if (request.Phone is not null) business.Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();
            }

            await db.SaveChangesAsync(ct);
            return Results.Ok(new { displayName = account.DisplayName, email = account.Email, membershipRole = membership.Role, businessName = business.Name, business.Slug, business.Phone });
        });
    }
}

public sealed record AccountProfileDto(Guid UserId, string DisplayName, string Email, string AppRole, string? MembershipRole,
    string? BusinessName, string? BusinessSlug, string? BusinessPhone, string? SubscriptionStatus, AccountSubscriptionDto? Subscription);
public sealed record AccountSubscriptionDto(string Status, decimal MonthlyPrice, string Currency, DateTimeOffset TrialEndsAt);
public sealed record AccountProfileUpdateRequest(string? DisplayName, string? BusinessName, string? Phone);