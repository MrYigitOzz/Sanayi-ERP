using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// RFC 6238 TOTP with SHA-1, 6 digits and a 30 second period. Authenticator apps
/// expect the standard Base32 secret, so no custom encoding is used here.
/// </summary>
public static class Totp
{
    private const string Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private const int StepSeconds = 30;
    private const int Digits = 6;

    public static string GenerateSecret() => Base32Encode(RandomNumberGenerator.GetBytes(20));

    public static string Compute(string secret, long step)
    {
        var key = Base32Decode(secret);
        var counter = BitConverter.GetBytes(step);
        if (BitConverter.IsLittleEndian) Array.Reverse(counter);
        using var hmac = new HMACSHA1(key);
        var hash = hmac.ComputeHash(counter);
        var offset = hash[^1] & 0x0f;
        var binary = ((hash[offset] & 0x7f) << 24)
            | (hash[offset + 1] << 16)
            | (hash[offset + 2] << 8)
            | hash[offset + 3];
        return (binary % 1_000_000).ToString("D6");
    }

    public static bool TryVerify(string secret, string code, long? lastAcceptedStep, out long matchedStep)
    {
        matchedStep = 0;
        var normalized = new string(code.Where(char.IsDigit).ToArray());
        if (normalized.Length != Digits) return false;
        var currentStep = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / StepSeconds;
        // Allow one period of clock drift in each direction.
        for (var offset = -1; offset <= 1; offset++)
        {
            var step = currentStep + offset;
            if (lastAcceptedStep is long last && step <= last) continue;
            var expected = Compute(secret, step);
            if (CryptographicOperations.FixedTimeEquals(
                    Encoding.ASCII.GetBytes(expected),
                    Encoding.ASCII.GetBytes(normalized)))
            {
                matchedStep = step;
                return true;
            }
        }
        return false;
    }

    public static string BuildUri(string email, string secret, string issuer = "Servis360") =>
        $"otpauth://totp/{Uri.EscapeDataString(issuer)}:{Uri.EscapeDataString(email)}" +
        $"?secret={secret}&issuer={Uri.EscapeDataString(issuer)}&algorithm=SHA1&digits={Digits}&period={StepSeconds}";

    public static string Base32Encode(byte[] data)
    {
        var output = new StringBuilder();
        var buffer = 0;
        var bits = 0;
        foreach (var value in data)
        {
            buffer = (buffer << 8) | value;
            bits += 8;
            while (bits >= 5)
            {
                output.Append(Alphabet[(buffer >> (bits - 5)) & 31]);
                bits -= 5;
            }
        }
        if (bits > 0) output.Append(Alphabet[(buffer << (5 - bits)) & 31]);
        return output.ToString();
    }

    public static byte[] Base32Decode(string value)
    {
        var cleaned = value.Trim().Replace(" ", "").TrimEnd('=').ToUpperInvariant();
        var bytes = new List<byte>(cleaned.Length * 5 / 8);
        var buffer = 0;
        var bits = 0;
        foreach (var character in cleaned)
        {
            var index = Alphabet.IndexOf(character);
            if (index < 0) throw new FormatException("Geçersiz Base32 karakteri.");
            buffer = (buffer << 5) | index;
            bits += 5;
            if (bits >= 8)
            {
                bytes.Add((byte)((buffer >> (bits - 8)) & 0xff));
                bits -= 8;
            }
        }
        return bytes.ToArray();
    }
}

/// <summary>
/// Protects TOTP secrets at rest with the application data-protection key ring.
/// The key ring must be backed up with the database; losing it only means MFA reset.
/// </summary>
public sealed class MfaSecretProtector(IDataProtectionProvider provider)
{
    private readonly IDataProtector _protector = provider.CreateProtector("SanayiOtoServis.MfaTotp.v1");

    public string Protect(string secret) => _protector.Protect(secret);

    public bool TryUnprotect(string? protectedSecret, out string secret)
    {
        secret = "";
        if (string.IsNullOrWhiteSpace(protectedSecret)) return false;
        try
        {
            secret = _protector.Unprotect(protectedSecret);
            return true;
        }
        catch (CryptographicException)
        {
            return false;
        }
    }
}

public sealed record MfaLoginContext(
    Guid UserId,
    string Role,
    Guid? TenantId,
    string MembershipRole,
    bool PlatformOwner,
    Guid? SupportActorId);

public sealed record MfaChallengePayload(
    string Purpose,
    MfaLoginContext Context,
    DateTimeOffset ExpiresAt);

/// <summary>
/// Short-lived, tamper-proof tokens issued after the password step. The token is
/// data-protected and never stored in the database, so it cannot be replayed after
/// expiry and does not add a server-side session table.
/// </summary>
public sealed class MfaChallengeService(IDataProtectionProvider provider)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly IDataProtector _protector = provider.CreateProtector("SanayiOtoServis.MfaChallenge.v1");

    public string Create(string purpose, MfaLoginContext context, TimeSpan lifetime) =>
        _protector.Protect(JsonSerializer.Serialize(
            new MfaChallengePayload(purpose, context, DateTimeOffset.UtcNow.Add(lifetime)),
            JsonOptions));

    public bool TryRead(string? token, string purpose, out MfaLoginContext context)
    {
        context = null!;
        if (string.IsNullOrWhiteSpace(token)) return false;
        try
        {
            var payload = JsonSerializer.Deserialize<MfaChallengePayload>(_protector.Unprotect(token), JsonOptions);
            if (payload is null || payload.Purpose != purpose || payload.ExpiresAt <= DateTimeOffset.UtcNow) return false;
            context = payload.Context;
            return true;
        }
        catch (Exception ex) when (ex is CryptographicException or JsonException or FormatException)
        {
            return false;
        }
    }
}

public static class MfaRecoveryCodes
{
    private const string Alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    public static IReadOnlyList<string> Generate(int count = 10)
    {
        var codes = new List<string>(count);
        for (var i = 0; i < count; i++)
        {
            var characters = new char[10];
            for (var j = 0; j < characters.Length; j++)
                characters[j] = Alphabet[RandomNumberGenerator.GetInt32(Alphabet.Length)];
            codes.Add($"{new string(characters, 0, 5)}-{new string(characters, 5, 5)}");
        }
        return codes;
    }

    public static string Normalize(string code) =>
        new string(code.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();

    public static string Hash(string code) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Normalize(code))));
}

public enum MfaVerificationResult { Failed, Totp, RecoveryCode }

public static class MfaService
{
    public const int MaxFailedAttempts = 5;
    public static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);

    /// <summary>
    /// MFA is mandatory for platform owners only. Business accounts may enable it
    /// voluntarily from settings (once enabled, every login verifies a code).
    /// </summary>
    public static bool IsRequired(UserAccount user, string? membershipRole) =>
        user.IsPlatformOwner;

    public static bool IsLocked(UserAccount user, out DateTimeOffset lockedUntil)
    {
        lockedUntil = user.LockoutEnd ?? DateTimeOffset.MinValue;
        return user.LockoutEnd is DateTimeOffset end && end > DateTimeOffset.UtcNow;
    }

    public static async Task<string> EnsureSecretAsync(
        UserAccount user,
        AppDbContext db,
        MfaSecretProtector protector,
        CancellationToken cancellationToken)
    {
        if (protector.TryUnprotect(user.TotpSecretProtected, out var existing)) return existing;
        var secret = Totp.GenerateSecret();
        user.TotpSecretProtected = protector.Protect(secret);
        await db.SaveChangesAsync(cancellationToken);
        return secret;
    }

    public static async Task<MfaVerificationResult> VerifyAsync(
        UserAccount user,
        string code,
        AppDbContext db,
        MfaSecretProtector protector,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(code)) return MfaVerificationResult.Failed;

        if (user.MfaEnabled && protector.TryUnprotect(user.TotpSecretProtected, out var secret)
            && Totp.TryVerify(secret, code, user.LastTotpStep, out var matchedStep))
        {
            user.LastTotpStep = matchedStep;
            return MfaVerificationResult.Totp;
        }

        var hash = MfaRecoveryCodes.Hash(code);
        var candidates = await db.MfaRecoveryCodes
            .Where(x => x.UserId == user.Id && x.UsedAt == null)
            .ToListAsync(cancellationToken);
        foreach (var candidate in candidates)
        {
            if (!CryptographicOperations.FixedTimeEquals(
                    Encoding.ASCII.GetBytes(candidate.CodeHash),
                    Encoding.ASCII.GetBytes(hash))) continue;
            candidate.UsedAt = DateTimeOffset.UtcNow;
            return MfaVerificationResult.RecoveryCode;
        }

        return MfaVerificationResult.Failed;
    }

    /// <summary>Returns true when the failure just triggered a lockout.</summary>
    public static async Task<bool> RegisterFailureAsync(
        UserAccount user,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        user.FailedLoginCount++;
        var locked = user.FailedLoginCount >= MaxFailedAttempts;
        if (locked)
        {
            user.FailedLoginCount = 0;
            user.LockoutEnd = DateTimeOffset.UtcNow.Add(LockoutDuration);
        }
        await db.SaveChangesAsync(cancellationToken);
        return locked;
    }

    public static void ResetFailures(UserAccount user)
    {
        user.FailedLoginCount = 0;
        user.LockoutEnd = null;
    }

    public static async Task<IReadOnlyList<string>> ReplaceRecoveryCodesAsync(
        UserAccount user,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var existing = await db.MfaRecoveryCodes.Where(x => x.UserId == user.Id).ToListAsync(cancellationToken);
        db.MfaRecoveryCodes.RemoveRange(existing);
        var codes = MfaRecoveryCodes.Generate();
        foreach (var code in codes)
            db.MfaRecoveryCodes.Add(new MfaRecoveryCode { UserId = user.Id, CodeHash = MfaRecoveryCodes.Hash(code) });
        return codes;
    }

    public static async Task ResetMfaAsync(
        UserAccount user,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        user.MfaEnabled = false;
        user.MfaEnabledAt = null;
        user.TotpSecretProtected = null;
        user.LastTotpStep = null;
        user.FailedLoginCount = 0;
        user.LockoutEnd = null;
        user.SessionStamp = Guid.NewGuid().ToString("N");
        var codes = await db.MfaRecoveryCodes.Where(x => x.UserId == user.Id).ToListAsync(cancellationToken);
        db.MfaRecoveryCodes.RemoveRange(codes);
    }

    public static bool VerifyPassword(UserAccount user, string? password) =>
        !string.IsNullOrWhiteSpace(password)
        && new PasswordHasher<UserAccount>().VerifyHashedPassword(user, user.PasswordHash, password) != PasswordVerificationResult.Failed;
}

/// <summary>
/// Decides whether a successful password check can create a session or must first
/// go through MFA. Required roles are forced to enrol on their next sign-in.
/// </summary>
public static class MfaGate
{
    public static async Task<IResult?> BeginAsync(
        HttpContext http,
        UserAccount user,
        string role,
        Guid? tenantId,
        string membershipRole,
        bool platformOwner,
        Guid? supportActorId,
        AppDbContext db,
        MfaChallengeService challenges,
        MfaSecretProtector secrets,
        CancellationToken cancellationToken)
    {
        var context = new MfaLoginContext(user.Id, role, tenantId, membershipRole, platformOwner, supportActorId);

        if (user.MfaEnabled)
        {
            if (!secrets.TryUnprotect(user.TotpSecretProtected, out _))
                return Results.Json(new
                {
                    message = "MFA yapılandırması okunamadı. Platform yöneticinizden MFA sıfırlaması isteyin."
                }, statusCode: StatusCodes.Status409Conflict);
            return Results.Ok(new
            {
                mfaRequired = true,
                challengeToken = challenges.Create("login", context, TimeSpan.FromMinutes(5))
            });
        }

        if (MfaService.IsRequired(user, membershipRole))
        {
            var secret = await MfaService.EnsureSecretAsync(user, db, secrets, cancellationToken);
            return Results.Ok(new
            {
                mfaSetupRequired = true,
                setupToken = challenges.Create("setup", context, TimeSpan.FromMinutes(15)),
                secret,
                otpauthUri = Totp.BuildUri(user.Email, secret)
            });
        }

        await AuthEndpoints.SignIn(http, user, role, tenantId, membershipRole, platformOwner, supportActorId);
        return null;
    }

    public static IResult Locked(DateTimeOffset lockedUntil) =>
        Results.Json(new
        {
            message = $"Çok fazla başarısız deneme nedeniyle hesap geçici olarak kilitlendi. {lockedUntil.ToLocalTime():HH:mm} civarında tekrar deneyin."
        }, statusCode: StatusCodes.Status423Locked);
}
