using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Generates high-entropy temporary passwords for accounts provisioned by the platform owner.
/// Ambiguous characters are intentionally excluded so the password can be read over the phone.
/// </summary>
public static class SecurePassword
{
    private const string Upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    private const string Lower = "abcdefghijkmnopqrstuvwxyz";
    private const string Digits = "23456789";
    private const string Symbols = "!@#$%*?";
    private const string All = Upper + Lower + Digits + Symbols;

    public static string Generate(int length = 16)
    {
        if (length < 12) throw new ArgumentOutOfRangeException(nameof(length), "Parola en az 12 karakter olmalı.");

        var chars = new char[length];
        chars[0] = Pick(Upper);
        chars[1] = Pick(Lower);
        chars[2] = Pick(Digits);
        chars[3] = Pick(Symbols);
        for (var i = 4; i < length; i++) chars[i] = Pick(All);

        for (var i = chars.Length - 1; i > 0; i--)
        {
            var j = RandomNumberGenerator.GetInt32(i + 1);
            (chars[i], chars[j]) = (chars[j], chars[i]);
        }
        return new string(chars);
    }

    private static char Pick(string set) => set[RandomNumberGenerator.GetInt32(set.Length)];
}

/// <summary>
/// Stores recoverable, encrypted account passwords for platform-owner support. The data-protection
/// key ring is persisted on the configured volume; losing that volume only means passwords must be reset.
/// </summary>
public sealed class PasswordVaultService
{
    private readonly IDataProtector _protector;

    public PasswordVaultService(IDataProtectionProvider provider, IConfiguration configuration)
    {
        _protector = provider.CreateProtector("SanayiOtoServis.AccountPasswordVault.v1");
        Enabled = string.Equals(configuration["ALLOW_PASSWORD_REVEAL"], "true", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Recoverable password storage is opt-in. It is disabled by default because a
    /// support password vault turns a single server/key compromise into every user's
    /// plaintext password. The reset flow remains available when this is off.
    /// </summary>
    public bool Enabled { get; }

    public string Protect(string password) => _protector.Protect(password);

    public bool TryUnprotect(string? protectedPassword, out string password)
    {
        password = "";
        if (string.IsNullOrWhiteSpace(protectedPassword)) return false;
        try
        {
            password = _protector.Unprotect(protectedPassword);
            return true;
        }
        catch (CryptographicException)
        {
            return false;
        }
    }
}

public static class AccountProvisioning
{
    private static readonly PasswordHasher<UserAccount> Hasher = new();

    public static void SetPassword(UserAccount user, string password, AppDbContext db, PasswordVaultService vault, Guid? actorUserId, AccountPasswordSecret? secret = null, bool revokeSessions = true)
    {
        user.PasswordHash = Hasher.HashPassword(user, password);
        if (revokeSessions) user.SessionStamp = Guid.NewGuid().ToString("N");

        if (!vault.Enabled)
        {
            // Remove any legacy recoverable copy as soon as a password is changed.
            if (secret is not null) db.AccountPasswordSecrets.Remove(secret);
            return;
        }

        var now = DateTimeOffset.UtcNow;
        if (secret is null)
        {
            db.AccountPasswordSecrets.Add(new AccountPasswordSecret
            {
                UserId = user.Id,
                ProtectedPassword = vault.Protect(password),
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByUserId = actorUserId,
                UpdatedByUserId = actorUserId
            });
        }
        else
        {
            secret.ProtectedPassword = vault.Protect(password);
            secret.UpdatedAt = now;
            secret.UpdatedByUserId = actorUserId;
        }
    }
}

public static class PlatformOwnerSeeder
{
    public static async Task SeedAsync(IServiceProvider services, IConfiguration configuration, ILogger logger, CancellationToken cancellationToken = default)
    {
        var emailValue = configuration["PLATFORM_OWNER_EMAIL"];
        var password = configuration["PLATFORM_OWNER_PASSWORD"];
        if (string.IsNullOrWhiteSpace(emailValue) && string.IsNullOrWhiteSpace(password)) return;

        if (string.IsNullOrWhiteSpace(emailValue) || string.IsNullOrWhiteSpace(password))
        {
            logger.LogWarning("PLATFORM_OWNER_EMAIL ve PLATFORM_OWNER_PASSWORD birlikte tanımlanmalı. Platform sahibi oluşturulmadı.");
            return;
        }

        var email = AuthEndpoints.NormalizeEmail(emailValue);
        if (!AuthEndpoints.IsValidEmail(email) || password.Length < 12)
        {
            logger.LogWarning("Platform sahibi e-postası geçersiz veya parola 12 karakterden kısa. Platform sahibi oluşturulmadı.");
            return;
        }

        var db = services.GetRequiredService<AppDbContext>();
        if (await db.Users.IgnoreQueryFilters().AnyAsync(x => x.IsPlatformOwner, cancellationToken))
        {
            logger.LogInformation("Platform sahibi zaten tanımlı; başlangıç hesabı atlandı.");
            return;
        }

        var user = await db.Users.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Email == email, cancellationToken);
        if (user is null)
        {
            user = new UserAccount { Email = email, FirstName = "Platform", LastName = "Yöneticisi" };
            db.Users.Add(user);
        }
        else
        {
            logger.LogWarning("Platform sahibi e-postası mevcut bir hesapla eşleşti; hesap platform sahibi olarak yükseltildi ve parolası ortam değişkeninden yenilendi.");
        }

        user.IsPlatformOwner = true;
        var vault = services.GetRequiredService<PasswordVaultService>();
        var secret = await db.AccountPasswordSecrets.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.UserId == user.Id, cancellationToken);
        AccountProvisioning.SetPassword(user, password, db, vault, user.Id, secret);
        await db.SaveChangesAsync(cancellationToken);
        logger.LogInformation("Platform sahibi hazır: {Email}", email);
    }
}
