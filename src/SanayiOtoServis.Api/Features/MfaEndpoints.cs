using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class MfaEndpoints
{
    public static void MapMfaEndpoints(this RouteGroupBuilder auth)
    {
        var group = auth.MapGroup("/mfa");

        group.MapPost("/verify", async (
            MfaVerifyRequest request,
            AppDbContext db,
            HttpContext http,
            MfaChallengeService challenges,
            MfaSecretProtector secrets,
            CancellationToken cancellationToken) =>
        {
            if (!challenges.TryRead(request.ChallengeToken, "login", out var context))
                return Results.BadRequest(new { message = "Doğrulama oturumu geçersiz veya süresi dolmuş. Lütfen yeniden giriş yapın." });

            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == context.UserId, cancellationToken);
            if (user is null) return Results.Unauthorized();
            if (MfaService.IsLocked(user, out var lockedUntil)) return MfaGate.Locked(lockedUntil);

            var result = await MfaService.VerifyAsync(user, request.Code, db, secrets, cancellationToken);
            if (result == MfaVerificationResult.Failed)
            {
                var locked = await MfaService.RegisterFailureAsync(user, db, cancellationToken);
                if (locked) return MfaGate.Locked(user.LockoutEnd!.Value);
                return Results.Json(new
                {
                    message = "Doğrulama kodu geçersiz. Authenticator uygulamasındaki güncel kodu veya bir kurtarma kodunu deneyin."
                }, statusCode: StatusCodes.Status401Unauthorized);
            }

            MfaService.ResetFailures(user);
            await db.SaveChangesAsync(cancellationToken);
            await AuthEndpoints.SignIn(http, user, context.Role, context.TenantId, context.MembershipRole, context.PlatformOwner, context.SupportActorId);
            return Results.Ok(new
            {
                userId = user.Id,
                user.DisplayName,
                user.Email,
                role = context.Role,
                platformOwner = context.PlatformOwner,
                recovered = result == MfaVerificationResult.RecoveryCode
            });
        }).RequireRateLimiting("auth");

        group.MapPost("/enable", async (
            MfaEnableRequest request,
            AppDbContext db,
            HttpContext http,
            MfaChallengeService challenges,
            MfaSecretProtector secrets,
            CancellationToken cancellationToken) =>
        {
            if (!challenges.TryRead(request.SetupToken, "setup", out var context))
                return Results.BadRequest(new { message = "MFA kurulum oturumu geçersiz veya süresi dolmuş. Lütfen yeniden giriş yapın." });

            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == context.UserId, cancellationToken);
            if (user is null) return Results.Unauthorized();
            if (MfaService.IsLocked(user, out var lockedUntil)) return MfaGate.Locked(lockedUntil);
            if (user.MfaEnabled) return Results.Conflict(new { message = "MFA bu hesap için zaten etkin." });
            if (!secrets.TryUnprotect(user.TotpSecretProtected, out var secret))
                return Results.Json(new { message = "MFA kurulum anahtarı okunamadı. Lütfen girişi yeniden başlatın." }, statusCode: StatusCodes.Status409Conflict);

            if (!Totp.TryVerify(secret, request.Code, user.LastTotpStep, out var matchedStep))
            {
                var locked = await MfaService.RegisterFailureAsync(user, db, cancellationToken);
                if (locked) return MfaGate.Locked(user.LockoutEnd!.Value);
                return Results.Json(new
                {
                    message = "Kod doğrulanamadı. Authenticator uygulamasının saat ayarını kontrol edip yeni kodu deneyin."
                }, statusCode: StatusCodes.Status401Unauthorized);
            }

            user.MfaEnabled = true;
            user.MfaEnabledAt = DateTimeOffset.UtcNow;
            user.LastTotpStep = matchedStep;
            MfaService.ResetFailures(user);
            var recoveryCodes = await MfaService.ReplaceRecoveryCodesAsync(user, db, cancellationToken);
            await db.SaveChangesAsync(cancellationToken);
            await AuthEndpoints.SignIn(http, user, context.Role, context.TenantId, context.MembershipRole, context.PlatformOwner, context.SupportActorId);
            return Results.Ok(new
            {
                userId = user.Id,
                user.DisplayName,
                user.Email,
                role = context.Role,
                platformOwner = context.PlatformOwner,
                recoveryCodes
            });
        }).RequireRateLimiting("auth");

        // Used by the settings screen when an already signed-in user volunteers for MFA.
        // Required roles normally receive the setup token from the login response instead.
        group.MapPost("/setup", async (HttpContext http, AppDbContext db,
            MfaChallengeService challenges, MfaSecretProtector secrets, CancellationToken cancellationToken) =>
        {
            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == UserId(http.User), cancellationToken);
            if (user is null) return Results.Unauthorized();
            if (user.MfaEnabled) return Results.Conflict(new { message = "MFA bu hesap için zaten etkin." });
            var membershipRole = http.User.FindFirstValue("membership_role") ?? "";
            var role = http.User.FindFirstValue("app_role") ?? "Shop";
            var tenantId = Guid.TryParse(http.User.FindFirstValue("tenant_id"), out var parsedTenant) ? parsedTenant : (Guid?)null;
            var platformOwner = http.User.HasClaim("platform_owner", "true");
            var secret = await MfaService.EnsureSecretAsync(user, db, secrets, cancellationToken);
            var context = new MfaLoginContext(user.Id, role, tenantId, membershipRole, platformOwner, null);
            return Results.Ok(new
            {
                setupToken = challenges.Create("setup", context, TimeSpan.FromMinutes(15)),
                secret,
                otpauthUri = Totp.BuildUri(user.Email, secret)
            });
        }).RequireAuthorization();

        group.MapGet("/status", async (HttpContext http, AppDbContext db, CancellationToken cancellationToken) =>
        {
            var userId = UserId(http.User);
            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == userId, cancellationToken);
            if (user is null) return Results.Unauthorized();
            var membershipRole = http.User.FindFirstValue("membership_role") ?? "";
            var remaining = await db.MfaRecoveryCodes.CountAsync(x => x.UserId == userId && x.UsedAt == null, cancellationToken);
            return Results.Ok(new
            {
                enabled = user.MfaEnabled,
                required = MfaService.IsRequired(user, membershipRole),
                recoveryCodesRemaining = remaining,
                enabledAt = user.MfaEnabledAt
            });
        }).RequireAuthorization();

        group.MapPost("/disable", async (
            MfaDisableRequest request,
            HttpContext http,
            AppDbContext db,
            MfaSecretProtector secrets,
            CancellationToken cancellationToken) =>
        {
            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == UserId(http.User), cancellationToken);
            if (user is null) return Results.Unauthorized();
            var membershipRole = http.User.FindFirstValue("membership_role") ?? "";
            if (MfaService.IsRequired(user, membershipRole))
                return Results.Json(new
                {
                    message = "Bu hesap için MFA zorunludur. Platform yöneticiniz gerekli olmadıkça kapatılamaz."
                }, statusCode: StatusCodes.Status403Forbidden);
            if (MfaService.IsLocked(user, out var lockedUntil)) return MfaGate.Locked(lockedUntil);
            if (!MfaService.VerifyPassword(user, request.Password)) return Results.Unauthorized();

            var result = await MfaService.VerifyAsync(user, request.Code, db, secrets, cancellationToken);
            if (result == MfaVerificationResult.Failed)
            {
                var locked = await MfaService.RegisterFailureAsync(user, db, cancellationToken);
                if (locked) return MfaGate.Locked(user.LockoutEnd!.Value);
                return Results.Json(new { message = "Parola veya doğrulama kodu geçersiz." }, statusCode: StatusCodes.Status401Unauthorized);
            }

            await MfaService.ResetMfaAsync(user, db, cancellationToken);
            await db.SaveChangesAsync(cancellationToken);
            await http.SignOutAsync("app-cookie");
            await http.SignOutAsync("support-return");
            Csrf.Clear(http);
            return Results.NoContent();
        }).RequireAuthorization();

        group.MapPost("/recovery-codes", async (
            MfaRecoveryCodesRequest request,
            HttpContext http,
            AppDbContext db,
            MfaSecretProtector secrets,
            CancellationToken cancellationToken) =>
        {
            var user = await db.Users.SingleOrDefaultAsync(x => x.Id == UserId(http.User), cancellationToken);
            if (user is null) return Results.Unauthorized();
            if (!user.MfaEnabled) return Results.Conflict(new { message = "MFA bu hesap için etkin değil." });
            if (MfaService.IsLocked(user, out var lockedUntil)) return MfaGate.Locked(lockedUntil);
            if (!MfaService.VerifyPassword(user, request.Password)) return Results.Unauthorized();

            var result = await MfaService.VerifyAsync(user, request.Code, db, secrets, cancellationToken);
            if (result == MfaVerificationResult.Failed)
            {
                var locked = await MfaService.RegisterFailureAsync(user, db, cancellationToken);
                if (locked) return MfaGate.Locked(user.LockoutEnd!.Value);
                return Results.Json(new { message = "Parola veya doğrulama kodu geçersiz." }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var recoveryCodes = await MfaService.ReplaceRecoveryCodesAsync(user, db, cancellationToken);
            MfaService.ResetFailures(user);
            await db.SaveChangesAsync(cancellationToken);
            return Results.Ok(new { recoveryCodes, message = "Eski kurtarma kodları geçersiz kılındı." });
        }).RequireAuthorization();
    }

    private static Guid UserId(ClaimsPrincipal user) =>
        Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
}

public sealed record MfaVerifyRequest(string ChallengeToken, string Code);
public sealed record MfaEnableRequest(string SetupToken, string Code);
public sealed record MfaDisableRequest(string Password, string Code);
public sealed record MfaRecoveryCodesRequest(string Password, string Code);
