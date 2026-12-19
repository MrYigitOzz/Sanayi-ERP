using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Operations snapshot for the platform console: dependency health, disk, recent 5xx,
/// backup freshness, TLS expiry and notification queues. Optional probes (backup, TLS)
/// report "not configured" instead of failing the whole panel.
/// </summary>
public static class PlatformHealthEndpoints
{
    public static void MapPlatformHealthEndpoints(this RouteGroupBuilder api)
    {
        var platform = api.MapGroup("/platform").RequireAuthorization("PlatformOwner");

        platform.MapGet("/health", async (HealthCheckService checks, AppDbContext db, RequestMetrics metrics, IDocumentStorage storage, IConfiguration configuration, IHostEnvironment environment, CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var report = await checks.CheckHealthAsync(ct);
            var database = report.Entries.GetValueOrDefault("database");
            var documents = report.Entries.GetValueOrDefault("documents");
            var diskPath = string.IsNullOrWhiteSpace(configuration["DISK_HEALTH_PATH"]) ? storage.RootPath : configuration["DISK_HEALTH_PATH"]!;
            var disk = ReadDisk(diskPath);
            var backup = ReadBackup(configuration);
            var tls = await ReadTlsAsync(configuration["TLS_CHECK_HOST"], ct);
            var emailQueued = await db.EmailOutbox.IgnoreQueryFilters().CountAsync(x => x.Status == "Queued", ct);
            var emailFailed = await db.EmailOutbox.IgnoreQueryFilters().CountAsync(x => x.Status == "Failed", ct);
            var smsQueued = await db.SmsOutbox.IgnoreQueryFilters().CountAsync(x => x.Status == "Queued", ct);
            var smsFailed = await db.SmsOutbox.IgnoreQueryFilters().CountAsync(x => x.Status == "Failed", ct);
            var subscriptions = await db.Subscriptions.IgnoreQueryFilters()
                .Where(x => x.Status != SubscriptionStatus.Cancelled)
                .GroupBy(x => x.Status)
                .Select(group => new { Status = group.Key.ToString(), Count = group.Count() })
                .ToListAsync(ct);

            return Results.Ok(new
            {
                generatedAt = now,
                environment = environment.EnvironmentName,
                uptimeSeconds = Environment.TickCount64 / 1000,
                database = new { ok = database.Status == HealthStatus.Healthy, status = database.Status.ToString(), description = database.Description },
                documents = new { ok = documents.Status == HealthStatus.Healthy, status = documents.Status.ToString(), path = storage.RootPath, description = documents.Description },
                disk,
                requests = metrics.Snapshot(now),
                backup,
                tls,
                outbox = new { emailQueued, emailFailed, smsQueued, smsFailed },
                subscriptions
            });
        });
    }

    private static object ReadDisk(string path)
    {
        try
        {
            var full = Path.GetFullPath(path);
            var drive = DriveInfo.GetDrives()
                .Where(d => d.IsReady && full.StartsWith(d.RootDirectory.FullName, StringComparison.Ordinal))
                .OrderByDescending(d => d.RootDirectory.FullName.Length)
                .FirstOrDefault();
            if (drive is null) return new { path, ok = false, totalBytes = 0L, freeBytes = 0L, usedPercent = 0d, message = "Disk bilgisi okunamadı." };
            var used = drive.TotalSize - drive.TotalFreeSpace;
            var percent = drive.TotalSize == 0 ? 0d : Math.Round(used * 100d / drive.TotalSize, 1);
            return new { path, ok = percent < 80, totalBytes = drive.TotalSize, freeBytes = drive.TotalFreeSpace, usedPercent = percent, warning = percent is >= 80 and < 90, critical = percent >= 90 };
        }
        catch (Exception ex)
        {
            return new { path, ok = false, totalBytes = 0L, freeBytes = 0L, usedPercent = 0d, message = "Disk bilgisi okunamadı: " + ex.Message };
        }
    }

    private static object ReadBackup(IConfiguration configuration)
    {
        var directory = configuration["BACKUP_STATUS_DIR"];
        if (string.IsNullOrWhiteSpace(directory)) return new { configured = false, message = "BACKUP_STATUS_DIR tanımlı değil." };
        var maxAgeHours = int.TryParse(configuration["BACKUP_MAX_AGE_HOURS"], out var configuredMax) ? Math.Clamp(configuredMax, 1, 720) : 48;
        var file = Path.Combine(directory, ".last-success");
        try
        {
            if (!File.Exists(file))
                return new { configured = true, exists = false, stale = true, maxAgeHours, message = "Son başarılı yedek işareti bulunamadı." };
            var info = new FileInfo(file);
            var lastSuccessAt = new DateTimeOffset(info.LastWriteTimeUtc, TimeSpan.Zero);
            var ageHours = Math.Round((DateTimeOffset.UtcNow - lastSuccessAt).TotalHours, 1);
            var lines = File.ReadAllLines(file).Take(20).ToArray();
            string? Value(string key) => lines.FirstOrDefault(line => line.StartsWith(key + "=", StringComparison.Ordinal))?.Substring(key.Length + 1);
            return new
            {
                configured = true,
                exists = true,
                lastSuccessAt,
                ageHours,
                maxAgeHours,
                stale = ageHours > maxAgeHours,
                archive = Value("archive"),
                bytes = Value("bytes"),
                offsite = Value("offsite")
            };
        }
        catch (Exception ex)
        {
            return new { configured = true, exists = false, stale = true, maxAgeHours, message = "Yedek durumu okunamadı: " + ex.Message };
        }
    }

    private static async Task<object> ReadTlsAsync(string? hostPort, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(hostPort)) return new { configured = false, message = "TLS_CHECK_HOST tanımlı değil." };
        var host = hostPort.Trim();
        var port = 443;
        var colon = host.LastIndexOf(':');
        if (colon > 0 && int.TryParse(host[(colon + 1)..], out var parsedPort)) { port = parsedPort; host = host[..colon]; }
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            using var client = new TcpClient();
            await client.ConnectAsync(host, port, timeout.Token);
            await using var ssl = new SslStream(client.GetStream(), false, (_, _, _, _) => true);
            await ssl.AuthenticateAsClientAsync(new SslClientAuthenticationOptions { TargetHost = host, EnabledSslProtocols = SslProtocols.None }, timeout.Token);
            if (ssl.RemoteCertificate is not X509Certificate2 certificate)
                return new { configured = true, ok = false, host, port, message = "Sertifika alınamadı." };
            var expiresAt = new DateTimeOffset(certificate.NotAfter.ToUniversalTime());
            var daysLeft = (int)Math.Floor((expiresAt - DateTimeOffset.UtcNow).TotalDays);
            return new { configured = true, ok = daysLeft >= 14, host, port, subject = certificate.Subject, expiresAt, daysLeft, warning = daysLeft < 30, critical = daysLeft < 14 };
        }
        catch (Exception ex)
        {
            return new { configured = true, ok = false, host, port, message = "TLS denetimi başarısız: " + ex.Message };
        }
    }
}
