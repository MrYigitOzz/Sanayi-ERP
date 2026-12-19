using System.Net;
using System.Net.Sockets;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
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

        // Public self-service registration is intentionally closed. Accounts are provisioned by the
        // platform owner (or by an existing tenant owner through a team invite).
        group.MapPost("/register", () => Results.Json(new
        {
            message = "Hesap oluşturma kapatıldı. İşletme hesabınızı platform yöneticisinden talep edin."
        }, statusCode: StatusCodes.Status403Forbidden)).RequireRateLimiting("auth");

        group.MapPost("/login", async (LoginRequest request, AppDbContext db, HttpContext http, IConfiguration configuration,
            MfaChallengeService challenges, MfaSecretProtector secrets, CancellationToken cancellationToken) =>
        {
            var email = NormalizeEmail(request.Email);
            var user = await db.Users.SingleOrDefaultAsync(x => x.Email == email, cancellationToken);
            if (user is not null && MfaService.IsLocked(user, out var lockedUntil)) return MfaGate.Locked(lockedUntil);
            if (user is null || Hasher.VerifyHashedPassword(user, user.PasswordHash, request.Password) == PasswordVerificationResult.Failed)
            {
                if (user is not null)
                {
                    var locked = await MfaService.RegisterFailureAsync(user, db, cancellationToken);
                    if (locked) return MfaGate.Locked(user.LockoutEnd!.Value);
                }
                return Results.Unauthorized();
            }
            // A correct password must not clear MFA failures. Only a completed MFA
            // challenge (or a non-MFA account) resets the shared lockout counter.
            if (!user.MfaEnabled)
            {
                MfaService.ResetFailures(user);
                await db.SaveChangesAsync(cancellationToken);
            }

            var platformMode = string.Equals(request.Mode, "platform", StringComparison.OrdinalIgnoreCase);
            var portalMode = string.Equals(request.Mode, "portal", StringComparison.OrdinalIgnoreCase);

            if (platformMode || (user.IsPlatformOwner && !portalMode && string.IsNullOrWhiteSpace(request.TenantSlug)))
            {
                if (!user.IsPlatformOwner) return Results.Unauthorized();
                if (!IsPlatformLoginAllowed(http, configuration))
                    return Results.Json(new { message = "Platform yöneticisi girişi yalnızca yerel ağdan yapılabilir." }, statusCode: StatusCodes.Status403Forbidden);
                var gate = await MfaGate.BeginAsync(http, user, "PlatformOwner", null, "", true, null, db, challenges, secrets, cancellationToken);
                if (gate is not null) return gate;
                return Results.Ok(new
                {
                    userId = user.Id, user.DisplayName, user.Email, role = "PlatformOwner", platformOwner = true
                });
            }

            if (portalMode)
            {
                if (!await db.VehicleOwnerships.AnyAsync(x => x.UserId == user.Id && x.ValidTo == null, cancellationToken)) return Results.Unauthorized();
                var gate = await MfaGate.BeginAsync(http, user, "Portal", null, "", false, null, db, challenges, secrets, cancellationToken);
                if (gate is not null) return gate;
                return Results.Ok(new { userId = user.Id, user.DisplayName, user.Email, role = "Portal", platformOwner = false });
            }

            var slug = NormalizeSlug(request.TenantSlug ?? "");
            var membership = await db.Memberships.IgnoreQueryFilters()
                .Where(x => x.UserId == user.Id && x.IsActive)
                .Join(db.Businesses, m => m.TenantId, b => b.Id, (m, b) => new { m, b })
                .SingleOrDefaultAsync(x => x.b.Slug == slug, cancellationToken);
            if (membership is null) return Results.Unauthorized();
            var shopGate = await MfaGate.BeginAsync(http, user, "Shop", membership.m.TenantId, membership.m.Role, false, null, db, challenges, secrets, cancellationToken);
            if (shopGate is not null) return shopGate;
            return Results.Ok(new { userId = user.Id, user.DisplayName, user.Email, businessName = membership.b.Name, businessSlug = membership.b.Slug, role = membership.m.Role, platformOwner = user.IsPlatformOwner });
        }).RequireRateLimiting("auth");

        group.MapPost("/portal-register", async (PortalRegisterRequest request, AppDbContext db, HttpContext http) =>
        {
            var email = NormalizeEmail(request.Email);
            var firstName = request.FirstName?.Trim();
            var lastName = request.LastName?.Trim();
            if ((request.Password?.Length ?? 0) < 12 || !IsValidEmail(email) || string.IsNullOrWhiteSpace(request.InviteToken) || string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(lastName))
                return Results.BadRequest(new { message = "Geçerli e-posta, ad, soyad, davet kodu ve en az 12 karakterli parola gerekli." });
            if (firstName.Length > 80 || lastName.Length > 80)
                return Results.BadRequest(new { message = "Ad ve soyad en fazla 80 karakter olabilir." });

            var invite = await db.PortalInvites.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TokenHash == HashToken(request.InviteToken));
            if (invite is null || invite.RedeemedAt != null || invite.ExpiresAt <= DateTimeOffset.UtcNow)
                return Results.BadRequest(new { message = "Davet bağlantısı geçersiz veya süresi dolmuş." });
            if (!string.IsNullOrWhiteSpace(invite.Email) && invite.Email != email)
                return Results.BadRequest(new { message = "Davet bağlantısı farklı bir e-posta adresi için oluşturulmuş." });
            if (await db.Users.AnyAsync(x => x.Email == email))
                return Results.Conflict(new { code = "account_exists", message = "Bu e-posta ile bir hesap zaten var. Giriş yapıp aynı bağlantıyı kullanarak aracı hesabınıza bağlayabilirsiniz." });

            var user = new UserAccount { Email = email, FirstName = firstName, LastName = lastName };
            user.PasswordHash = Hasher.HashPassword(user, request.Password!);
            db.Users.Add(user);

            var claimError = await RedeemPortalInviteAsync(db, invite, user, email);
            if (claimError is not null) return Results.Conflict(new { message = claimError });

            await db.SaveChangesAsync();
            await SignIn(http, user, "Portal", null);
            return Results.Created("/api/v1/me", new { userId = user.Id, displayName = user.DisplayName, firstName = user.FirstName, lastName = user.LastName, role = "Portal" });
        }).RequireRateLimiting("auth");

        // Existing accounts (for example a workshop employee who is also a vehicle owner) can claim
        // a vehicle with their current credentials. Portal login alone cannot start this flow because
        // an active vehicle ownership is required after sign-in.
        group.MapPost("/portal-claim", async (PortalClaimLoginRequest request, AppDbContext db, HttpContext http,
            MfaChallengeService challenges, MfaSecretProtector secrets, CancellationToken cancellationToken) =>
        {
            var email = NormalizeEmail(request.Email);
            if (!IsValidEmail(email) || string.IsNullOrWhiteSpace(request.Password) || string.IsNullOrWhiteSpace(request.InviteToken))
                return Results.BadRequest(new { message = "Geçerli e-posta, parola ve bağlantı kodu gerekli." });

            var user = await db.Users.SingleOrDefaultAsync(x => x.Email == email, cancellationToken);
            if (user is not null && MfaService.IsLocked(user, out var lockedUntil)) return MfaGate.Locked(lockedUntil);
            if (user is null || Hasher.VerifyHashedPassword(user, user.PasswordHash, request.Password) == PasswordVerificationResult.Failed)
            {
                if (user is not null)
                {
                    var locked = await MfaService.RegisterFailureAsync(user, db, cancellationToken);
                    if (locked) return MfaGate.Locked(user.LockoutEnd!.Value);
                }
                return Results.Unauthorized();
            }
            if (!user.MfaEnabled) MfaService.ResetFailures(user);

            var invite = await db.PortalInvites.IgnoreQueryFilters()
                .SingleOrDefaultAsync(x => x.TokenHash == HashToken(request.InviteToken.Trim()), cancellationToken);
            if (invite is null) return Results.BadRequest(new { message = "Bağlantı geçersiz veya süresi dolmuş." });

            var error = await RedeemPortalInviteAsync(db, invite, user, email);
            if (error is not null) return Results.Conflict(new { message = error });

            await db.SaveChangesAsync(cancellationToken);
            var gate = await MfaGate.BeginAsync(http, user, "Portal", null, "", false, null, db, challenges, secrets, cancellationToken);
            if (gate is not null) return gate;
            return Results.Ok(new { userId = user.Id, user.DisplayName, user.Email, role = "Portal", platformOwner = user.IsPlatformOwner });
        }).RequireRateLimiting("auth");

        group.MapPost("/team-register", async (TeamRegisterRequest request, AppDbContext db, HttpContext http,
            MfaChallengeService challenges, MfaSecretProtector secrets, CancellationToken cancellationToken) =>
        {
            var email = NormalizeEmail(request.Email);
            var firstName = request.FirstName?.Trim();
            var lastName = request.LastName?.Trim();
            if ((request.Password?.Length ?? 0) < 12 || !IsValidEmail(email) || string.IsNullOrWhiteSpace(request.InviteToken) || string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(lastName))
                return Results.BadRequest(new { message = "Geçerli e-posta, ad, soyad, davet kodu ve en az 12 karakterli parola gerekli." });
            var invite = await db.TeamInvites.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TokenHash == HashToken(request.InviteToken), cancellationToken);
            if (invite is null || invite.RedeemedAt != null || invite.ExpiresAt <= DateTimeOffset.UtcNow || invite.Email != email)
                return Results.BadRequest(new { message = "Ekip daveti geçersiz, süresi dolmuş veya e-posta ile eşleşmiyor." });
            if (await db.Users.AnyAsync(x => x.Email == email, cancellationToken)) return Results.Conflict(new { message = "Bu e-posta zaten kayıtlı. İşletme yöneticinizden hesabınıza üyelik eklemesini isteyin." });
            var user = new UserAccount { Email = email, FirstName = firstName, LastName = lastName };
            user.PasswordHash = Hasher.HashPassword(user, request.Password!);
            db.Users.Add(user);
            db.Memberships.Add(new Membership { TenantId = invite.TenantId, UserId = user.Id, Role = invite.Role, JobTitle = invite.JobTitle });
            invite.RedeemedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(cancellationToken);
            var gate = await MfaGate.BeginAsync(http, user, "Shop", invite.TenantId, invite.Role, false, null, db, challenges, secrets, cancellationToken);
            if (gate is not null) return gate;
            return Results.Created("/api/v1/me", new { userId = user.Id, displayName = user.DisplayName, firstName = user.FirstName, lastName = user.LastName, role = invite.Role, jobTitle = invite.JobTitle });
        }).RequireRateLimiting("auth");

        group.MapPost("/logout", async (HttpContext http) =>
        {
            if (http.User.HasClaim(x => x.Type == "support_actor_id"))
            {
                var restored = await http.AuthenticateAsync("support-return");
                if (restored.Succeeded && restored.Principal?.FindFirstValue(ClaimTypes.NameIdentifier) is not null)
                {
                    await http.SignOutAsync("support-return");
                    await http.SignInAsync("app-cookie", restored.Principal, SessionPolicy.PropertiesFor(restored.Principal));
                    Csrf.RotateCookie(http);
                    return Results.Ok(new { supportReturn = true, redirect = "/" });
                }
            }
            await http.SignOutAsync("app-cookie");
            await http.SignOutAsync("support-return");
            Csrf.Clear(http);
            return Results.NoContent();
        });
        // Self-service password change: rotates the session stamp (killing every other
        // session) and signs the current one out so the new password must be used.
        group.MapPost("/password", async (PasswordChangeRequest request, AppDbContext db, HttpContext http, PasswordVaultService vault, ClaimsPrincipal user, CancellationToken cancellationToken) =>
        {
            if (!Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Results.Unauthorized();
            var account = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, cancellationToken);
            if (account is null) return Results.Unauthorized();
            if (Hasher.VerifyHashedPassword(account, account.PasswordHash, request.CurrentPassword) == PasswordVerificationResult.Failed)
                return Results.BadRequest(new { message = "Mevcut parola doğru değil." });
            if (request.NewPassword is not { Length: >= 12 })
                return Results.BadRequest(new { message = "Yeni parola en az 12 karakter olmalı." });
            if (request.NewPassword == request.CurrentPassword)
                return Results.BadRequest(new { message = "Yeni parola mevcut paroladan farklı olmalı." });
            var secret = await db.AccountPasswordSecrets.SingleOrDefaultAsync(x => x.UserId == userId, cancellationToken);
            AccountProvisioning.SetPassword(account, request.NewPassword, db, vault, userId, secret);
            await db.SaveChangesAsync(cancellationToken);
            await http.SignOutAsync("app-cookie");
            Csrf.Clear(http);
            return Results.Ok(new { message = "Parola güncellendi. Yeni parolanızla giriş yapın." });
        }).RequireRateLimiting("auth");
        // Sign-in e-mail change: the new address must confirm a short code before it becomes
        // the account's e-mail, so a typo cannot lock the user out.
        group.MapPost("/email-change", async (EmailChangeRequest request, AppDbContext db, TenantScope tenant, ClaimsPrincipal user, CancellationToken cancellationToken) =>
        {
            if (!Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Results.Unauthorized();
            var account = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, cancellationToken);
            if (account is null) return Results.Unauthorized();
            var newEmail = NormalizeEmail(request.NewEmail ?? "");
            if (!IsValidEmail(newEmail)) return Results.BadRequest(new { message = "Geçerli bir e-posta adresi girin." });
            if (string.Equals(newEmail, account.Email, StringComparison.OrdinalIgnoreCase))
                return Results.BadRequest(new { message = "Yeni e-posta mevcut adresle aynı." });
            if (await db.Users.IgnoreQueryFilters().AnyAsync(x => x.Email == newEmail && x.Id != userId, cancellationToken))
                return Results.Conflict(new { message = "Bu e-posta başka bir hesapta kullanılıyor." });
            if (Hasher.VerifyHashedPassword(account, account.PasswordHash, request.Password) == PasswordVerificationResult.Failed)
                return Results.BadRequest(new { message = "Parola doğru değil." });

            var code = NewEmailChangeCode();
            account.PendingEmail = newEmail;
            account.EmailChangeCodeHash = HashToken(code);
            account.EmailChangeExpiresAt = DateTimeOffset.UtcNow.AddHours(2);
            var values = new Dictionary<string, string?> { ["name"] = account.DisplayName, ["email"] = newEmail, ["code"] = code, ["hours"] = "2" };
            db.EmailOutbox.Add(new EmailOutbox
            {
                // Account-level mail is not owned by a tenant; the outbox worker reads every
                // tenant with IgnoreQueryFilters, so an empty id keeps it tenant-neutral.
                TenantId = tenant.TenantId ?? Guid.Empty,
                To = newEmail,
                IdempotencyKey = $"email-change:{account.Id}:{Guid.NewGuid():N}",
                Subject = NotificationTemplates.Render(NotificationTemplates.EmailChangeSubject, values),
                Body = NotificationTemplates.Render(NotificationTemplates.EmailChangeBody, values)
            });
            await db.SaveChangesAsync(cancellationToken);
            return Results.Ok(new { pendingEmail = newEmail, message = "Onay kodu yeni adrese gönderildi." });
        }).RequireRateLimiting("auth");

        group.MapPost("/email-change/verify", async (EmailChangeVerifyRequest request, AppDbContext db, HttpContext http, ClaimsPrincipal user, CancellationToken cancellationToken) =>
        {
            if (!Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Results.Unauthorized();
            var account = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, cancellationToken);
            if (account is null) return Results.Unauthorized();
            if (account.PendingEmail is null || account.EmailChangeCodeHash is null || account.EmailChangeExpiresAt is null)
                return Results.BadRequest(new { message = "Bekleyen e-posta değişikliği yok." });
            if (account.EmailChangeExpiresAt < DateTimeOffset.UtcNow)
                return Results.BadRequest(new { message = "Onay kodunun süresi doldu; yeni kod isteyin." });
            if (HashToken(NormalizeEmailChangeCode(request.Code)) != account.EmailChangeCodeHash)
                return Results.BadRequest(new { message = "Onay kodu geçersiz." });
            if (await db.Users.IgnoreQueryFilters().AnyAsync(x => x.Email == account.PendingEmail && x.Id != account.Id, cancellationToken))
                return Results.Conflict(new { message = "Bu e-posta başka bir hesapta kullanılıyor." });
            account.Email = account.PendingEmail;
            account.PendingEmail = null;
            account.EmailChangeCodeHash = null;
            account.EmailChangeExpiresAt = null;
            account.SessionStamp = Guid.NewGuid().ToString("N");
            await db.SaveChangesAsync(cancellationToken);
            await http.SignOutAsync("app-cookie");
            Csrf.Clear(http);
            return Results.Ok(new { email = account.Email, message = "E-posta güncellendi. Yeni adresinizle giriş yapın." });
        }).RequireRateLimiting("auth");

        group.MapPost("/email-change/cancel", async (AppDbContext db, ClaimsPrincipal user, CancellationToken cancellationToken) =>
        {
            if (!Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Results.Unauthorized();
            var account = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, cancellationToken);
            if (account is null) return Results.Unauthorized();
            account.PendingEmail = null;
            account.EmailChangeCodeHash = null;
            account.EmailChangeExpiresAt = null;
            await db.SaveChangesAsync(cancellationToken);
            return Results.Ok(new { message = "Bekleyen e-posta değişikliği iptal edildi." });
        }).RequireRateLimiting("auth");
        group.MapMfaEndpoints();
        return group;
    }

    /// <summary>
    /// Links a vehicle to a portal user through a shop-created invite. Invites created for a known
    /// e-mail are bound to that address; claim links created for plate-first intake have no e-mail
    /// and adopt the e-mail of the first owner who redeems them.
    /// </summary>
    public static async Task<string?> RedeemPortalInviteAsync(AppDbContext db, PortalInvite invite, UserAccount user, string email)
    {
        if (invite.RedeemedAt != null)
        {
            var alreadyOwned = await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == invite.VehicleId && x.UserId == user.Id && x.ValidTo == null);
            return alreadyOwned ? null : "Bu bağlantı daha önce kullanılmış.";
        }
        if (invite.ExpiresAt <= DateTimeOffset.UtcNow) return "Bu bağlantının süresi dolmuş.";
        if (!string.IsNullOrWhiteSpace(invite.Email) && invite.Email != email) return "Bağlantı farklı bir e-posta adresi için oluşturulmuş.";

        var customer = await db.Customers.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.TenantId == invite.TenantId && x.Id == invite.CustomerId);
        if (customer is null) return "Servis kaydı bulunamadı.";
        if (!string.IsNullOrWhiteSpace(customer.Email) && customer.Email.Trim().ToLowerInvariant() != email)
            return "Bu araç serviste farklı bir e-posta ile kayıtlı. Lütfen servisle iletişime geçin.";
        var linked = await db.CustomerVehicles.IgnoreQueryFilters().AnyAsync(x => x.TenantId == invite.TenantId && x.CustomerId == invite.CustomerId && x.VehicleId == invite.VehicleId);
        if (!linked) return "Araç bu servis müşterisine bağlı değil.";
        if (!await db.Vehicles.AnyAsync(x => x.Id == invite.VehicleId)) return "Araç kaydı bulunamadı.";

        if (string.IsNullOrWhiteSpace(customer.Email)) customer.Email = email;
        // Plate-first intake creates a placeholder customer ("Araç Sahibi") because the owner
        // has not identified themselves yet. Once the invite is redeemed, replace that
        // placeholder with the account's real name so the work order and customer list are
        // immediately meaningful to the shop. Real names and company records are preserved.
        if (IsPlaceholderCustomerName(customer) && !string.IsNullOrWhiteSpace(user.FirstName) && !string.IsNullOrWhiteSpace(user.LastName))
        {
            customer.FirstName = user.FirstName.Trim();
            customer.LastName = user.LastName.Trim();
        }
        if (!await db.VehicleOwnerships.AnyAsync(x => x.VehicleId == invite.VehicleId && x.UserId == user.Id && x.ValidTo == null))
            db.VehicleOwnerships.Add(new VehicleOwnership { VehicleId = invite.VehicleId, UserId = user.Id, VerificationSource = "VerifiedShopInvite" });
        invite.RedeemedAt = DateTimeOffset.UtcNow;
        db.AuditEvents.Add(new AuditEvent
        {
            TenantId = invite.TenantId,
            UserId = user.Id,
            EntityType = "Vehicle",
            EntityId = invite.VehicleId,
            FieldName = "OwnerClaim",
            AfterValue = email,
            Reason = "Araç sahibi davet bağlantısıyla aracı ve servis geçmişini sahiplendi."
        });
        return null;
    }

    private static bool IsPlaceholderCustomerName(Customer customer)
    {
        if (!string.IsNullOrWhiteSpace(customer.CompanyName)) return false;
        var firstName = customer.FirstName.Trim();
        var lastName = customer.LastName.Trim();
        return string.Equals(lastName, "Sahibi", StringComparison.OrdinalIgnoreCase)
            || (firstName.Length == 0 && lastName.Length == 0);
    }

    public static async Task SignIn(HttpContext http, UserAccount user, string role, Guid? tenantId, string membershipRole = "", bool platformOwner = false, Guid? supportActorId = null, bool clearSupportReturn = true, string? supportReason = null)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.DisplayName),
            new(ClaimTypes.Email, user.Email),
            new("app_role", role),
            new("session_stamp", user.SessionStamp)
        };
        if (tenantId is Guid tenant) claims.Add(new Claim("tenant_id", tenant.ToString()));
        if (!string.IsNullOrWhiteSpace(membershipRole)) claims.Add(new Claim("membership_role", membershipRole));
        if (platformOwner) claims.Add(new Claim("platform_owner", "true"));
        if (supportActorId is Guid supportActor) claims.Add(new Claim("support_actor_id", supportActor.ToString()));
        if (!string.IsNullOrWhiteSpace(supportReason)) claims.Add(new Claim("support_reason", supportReason.Length > 200 ? supportReason[..200] : supportReason));
        if (clearSupportReturn) await http.SignOutAsync("support-return");
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, "app-cookie"));
        await http.SignInAsync("app-cookie", principal, SessionPolicy.PropertiesFor(principal));
        Csrf.RotateCookie(http);
    }

    /// <summary>
    /// Platform administration is intentionally unavailable from the public internet. Loopback and
    /// private/link-local addresses are accepted (local machine, office LAN, VPN). Set
    /// PLATFORM_LOGIN_LOCAL_ONLY=false only when the deployment is protected by another gate.
    /// </summary>
    private static bool IsPlatformLoginAllowed(HttpContext http, IConfiguration configuration)
    {
        if (string.Equals(configuration["PLATFORM_LOGIN_LOCAL_ONLY"], "false", StringComparison.OrdinalIgnoreCase)) return true;
        var ip = http.Connection.RemoteIpAddress;
        if (ip is null) return false;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return true;
        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            var bytes = ip.GetAddressBytes();
            return bytes[0] == 10
                || (bytes[0] == 172 && bytes[1] is >= 16 and <= 31)
                || (bytes[0] == 192 && bytes[1] == 168)
                || (bytes[0] == 169 && bytes[1] == 254);
        }
        return ip.AddressFamily == AddressFamily.InterNetworkV6
            && (ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.IsIPv6UniqueLocal);
    }

    public static string NormalizeEmail(string value) => value.Trim().ToLowerInvariant();
    public static bool IsValidEmail(string value) => value.Contains('@') && value.Split('@').Length == 2 && value.Split('@')[1].Contains('.');
    public static string NormalizeSlug(string value)
    {
        var chars = value.Trim().ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : '-').ToArray();
        return string.Join('-', new string(chars).Split('-', StringSplitOptions.RemoveEmptyEntries));
    }
    public static string HashToken(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    private static string NewEmailChangeCode()
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var chars = new char[10];
        for (var i = 0; i < chars.Length; i++) chars[i] = alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)];
        return $"{new string(chars, 0, 5)}-{new string(chars, 5, 5)}";
    }

    private static string NormalizeEmailChangeCode(string? value)
    {
        var raw = new string((value ?? "").Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
        return raw.Length == 10 ? $"{raw[..5]}-{raw[5..]}" : raw;
    }
}

public sealed record RegisterRequest(string Email, string Password, string FirstName, string LastName, string BusinessName, string? Slug, string? Phone, string BusinessCity, string BusinessDistrict, string BusinessAddress, string? BusinessPostalCode);
public sealed record LoginRequest(string Email, string Password, string? Mode, string? TenantSlug);
public sealed record PortalRegisterRequest(string Email, string Password, string FirstName, string LastName, string InviteToken);
public sealed record PortalClaimLoginRequest(string Email, string Password, string InviteToken);
public sealed record TeamRegisterRequest(string Email, string Password, string FirstName, string LastName, string InviteToken);
public sealed record PasswordChangeRequest(string CurrentPassword, string NewPassword);
public sealed record EmailChangeRequest(string NewEmail, string Password);
public sealed record EmailChangeVerifyRequest(string Code);
