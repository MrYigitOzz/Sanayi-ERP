using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Globalization;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class AuthEndpoints
{
    private static readonly PasswordHasher<UserAccount> Hasher = new();

    public static RouteGroupBuilder MapAuthEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/auth");

        group.MapPost("/register", async (RegisterRequest request, AppDbContext db, HttpContext http, IConfiguration configuration) =>
        {
            var email = NormalizeEmail(request.Email);
            if (!IsValidEmail(email) || request.Password.Length < 12 || string.IsNullOrWhiteSpace(request.BusinessName) || string.IsNullOrWhiteSpace(request.DisplayName))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["request"] = ["Geçerli e-posta, en az 12 karakterli parola, işletme adı ve kullanıcı adı gerekli."] });

            var slug = NormalizeSlug(request.Slug ?? request.BusinessName);
            if (string.IsNullOrWhiteSpace(slug)) return Results.BadRequest(new { message = "İşletme kısa adı geçersiz." });
            if (await db.Users.AnyAsync(x => x.Email == email) || await db.Businesses.AnyAsync(x => x.Slug == slug))
                return Results.Conflict(new { message = "E-posta veya işletme kısa adı zaten kullanılıyor." });

            var now = DateTimeOffset.UtcNow;
            var business = new Business { Name = request.BusinessName.Trim(), Slug = slug, Phone = request.Phone?.Trim() };
            var user = new UserAccount { Email = email, DisplayName = request.DisplayName.Trim() };
            user.PasswordHash = Hasher.HashPassword(user, request.Password);
            db.Businesses.Add(business);
            db.Users.Add(user);
            db.Memberships.Add(new Membership { TenantId = business.Id, UserId = user.Id, Role = "Owner" });
            var configuredPrice = decimal.TryParse(configuration["BILLING_MONTHLY_PRICE_TRY"], NumberStyles.Number, CultureInfo.InvariantCulture, out var parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0m;
            db.Subscriptions.Add(new Subscription { TenantId = business.Id, TrialStartsAt = now, TrialEndsAt = now.AddDays(30), MonthlyPrice = configuredPrice, Status = SubscriptionStatus.Trial });
            await db.SaveChangesAsync();
            await SignIn(http, user, "Shop", business.Id);
            return Results.Created("/api/v1/me", new { userId = user.Id, businessId = business.Id, businessName = business.Name, businessSlug = slug, role = "Owner", trialEndsAt = now.AddDays(30) });
        }).RequireRateLimiting("auth");

        group.MapPost("/login", async (LoginRequest request, AppDbContext db, HttpContext http) =>
        {
            var email = NormalizeEmail(request.Email);
            var user = await db.Users.SingleOrDefaultAsync(x => x.Email == email);
            if (user is null || Hasher.VerifyHashedPassword(user, user.PasswordHash, request.Password) == PasswordVerificationResult.Failed)
                return Results.Unauthorized();

            if (string.Equals(request.Mode, "portal", StringComparison.OrdinalIgnoreCase))
            {
                if (!await db.VehicleOwnerships.AnyAsync(x => x.UserId == user.Id && x.ValidTo == null)) return Results.Unauthorized();
                await SignIn(http, user, "Portal", null);
                return Results.Ok(new { userId = user.Id, user.DisplayName, role = "Portal" });
            }

            var slug = NormalizeSlug(request.TenantSlug ?? "");
            var membership = await db.Memberships.IgnoreQueryFilters()
                .Where(x => x.UserId == user.Id && x.IsActive)
                .Join(db.Businesses, m => m.TenantId, b => b.Id, (m, b) => new { m, b })
                .SingleOrDefaultAsync(x => x.b.Slug == slug);
            if (membership is null) return Results.Unauthorized();
            await SignIn(http, user, "Shop", membership.m.TenantId, membership.m.Role);
            return Results.Ok(new { userId = user.Id, user.DisplayName, businessName = membership.b.Name, businessSlug = membership.b.Slug, role = membership.m.Role });
        }).RequireRateLimiting("auth");

        group.MapPost("/portal-register", async (PortalRegisterRequest request, AppDbContext db, HttpContext http) =>
        {
            if (request.Password.Length < 12 || !IsValidEmail(NormalizeEmail(request.Email)) || string.IsNullOrWhiteSpace(request.InviteToken))
                return Results.BadRequest(new { message = "Geçerli e-posta, davet kodu ve en az 12 karakterli parola gerekli." });
            var tokenHash = HashToken(request.InviteToken);
            var invite = await db.PortalInvites.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TokenHash == tokenHash);
            if (invite is null || invite.RedeemedAt != null || invite.ExpiresAt <= DateTimeOffset.UtcNow || invite.Email != NormalizeEmail(request.Email))
                return Results.BadRequest(new { message = "Davet bağlantısı geçersiz, süresi dolmuş veya e-posta ile eşleşmiyor." });
            if (await db.Users.AnyAsync(x => x.Email == invite.Email)) return Results.Conflict(new { message = "Bu e-posta ile bir hesap zaten var. Portal girişi yapın." });

            var user = new UserAccount { Email = invite.Email, DisplayName = request.DisplayName.Trim() };
            user.PasswordHash = Hasher.HashPassword(user, request.Password);
            db.Users.Add(user);
            db.VehicleOwnerships.Add(new VehicleOwnership { VehicleId = invite.VehicleId, UserId = user.Id, VerificationSource = "VerifiedShopInvite" });
            invite.RedeemedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            await SignIn(http, user, "Portal", null);
            return Results.Created("/api/v1/me", new { userId = user.Id, user.DisplayName, role = "Portal" });
        }).RequireRateLimiting("auth");

        group.MapPost("/team-register", async (TeamRegisterRequest request, AppDbContext db, HttpContext http) =>
        {
            var email = NormalizeEmail(request.Email);
            if (request.Password.Length < 12 || !IsValidEmail(email) || string.IsNullOrWhiteSpace(request.InviteToken) || string.IsNullOrWhiteSpace(request.DisplayName))
                return Results.BadRequest(new { message = "Geçerli e-posta, davet kodu, kullanıcı adı ve en az 12 karakterli parola gerekli." });
            var invite = await db.TeamInvites.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TokenHash == HashToken(request.InviteToken));
            if (invite is null || invite.RedeemedAt != null || invite.ExpiresAt <= DateTimeOffset.UtcNow || invite.Email != email)
                return Results.BadRequest(new { message = "Ekip daveti geçersiz, süresi dolmuş veya e-posta ile eşleşmiyor." });
            if (await db.Users.AnyAsync(x => x.Email == email)) return Results.Conflict(new { message = "Bu e-posta zaten kayıtlı. İşletme yöneticinizden hesabınıza üyelik eklemesini isteyin." });
            var user = new UserAccount { Email = email, DisplayName = request.DisplayName.Trim() };
            user.PasswordHash = Hasher.HashPassword(user, request.Password);
            db.Users.Add(user);
            db.Memberships.Add(new Membership { TenantId = invite.TenantId, UserId = user.Id, Role = invite.Role });
            invite.RedeemedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            await SignIn(http, user, "Shop", invite.TenantId, invite.Role);
            return Results.Created("/api/v1/me", new { userId = user.Id, user.DisplayName, role = invite.Role });
        }).RequireRateLimiting("auth");

        group.MapPost("/logout", async (HttpContext http) => { await http.SignOutAsync(); return Results.NoContent(); });
        return group;
    }

    public static async Task SignIn(HttpContext http, UserAccount user, string role, Guid? tenantId, string membershipRole = "")
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.DisplayName),
            new(ClaimTypes.Email, user.Email),
            new("app_role", role)
        };
        if (tenantId is Guid tenant) claims.Add(new Claim("tenant_id", tenant.ToString()));
        if (!string.IsNullOrWhiteSpace(membershipRole)) claims.Add(new Claim("membership_role", membershipRole));
        await http.SignInAsync("app-cookie", new ClaimsPrincipal(new ClaimsIdentity(claims, "app-cookie")));
    }

    public static string NormalizeEmail(string value) => value.Trim().ToLowerInvariant();
    public static bool IsValidEmail(string value) => value.Contains('@') && value.Split('@').Length == 2 && value.Split('@')[1].Contains('.');
    public static string NormalizeSlug(string value)
    {
        var chars = value.Trim().ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : '-').ToArray();
        return string.Join('-', new string(chars).Split('-', StringSplitOptions.RemoveEmptyEntries));
    }
    public static string HashToken(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
}

public sealed record RegisterRequest(string Email, string Password, string DisplayName, string BusinessName, string? Slug, string? Phone);
public sealed record LoginRequest(string Email, string Password, string? Mode, string? TenantSlug);
public sealed record PortalRegisterRequest(string Email, string Password, string DisplayName, string InviteToken);
public sealed record TeamRegisterRequest(string Email, string Password, string DisplayName, string InviteToken);