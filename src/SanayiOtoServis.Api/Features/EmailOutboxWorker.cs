using System.Net;
using System.Net.Mail;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;

namespace SanayiOtoServis.Api.Features;

public sealed class EmailOutboxWorker(IServiceScopeFactory scopes, IConfiguration configuration, ILogger<EmailOutboxWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(2));
        do
        {
            try { await DispatchAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Email outbox dispatch failed."); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task DispatchAsync(CancellationToken ct)
    {
        var host = configuration["SMTP_HOST"];
        var from = configuration["SMTP_FROM"];
        if (string.IsNullOrWhiteSpace(host) || string.IsNullOrWhiteSpace(from)) return;
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var pending = await db.EmailOutbox.IgnoreQueryFilters().Where(x => x.Status == "Queued" && (x.NextAttemptAt == null || x.NextAttemptAt <= DateTimeOffset.UtcNow)).OrderBy(x => x.CreatedAt).Take(20).ToListAsync(ct);
        foreach (var item in pending)
        {
            try
            {
                using var message = new MailMessage(from, item.To, item.Subject, item.Body);
                using var client = new SmtpClient(host, int.TryParse(configuration["SMTP_PORT"], out var port) ? port : 587)
                {
                    EnableSsl = !string.Equals(configuration["SMTP_ENABLE_SSL"], "false", StringComparison.OrdinalIgnoreCase),
                    DeliveryMethod = SmtpDeliveryMethod.Network,
                    Timeout = 15000
                };
                var username = configuration["SMTP_USER"];
                var password = configuration["SMTP_PASSWORD"];
                if (!string.IsNullOrWhiteSpace(username)) client.Credentials = new NetworkCredential(username, password);
                await client.SendMailAsync(message, ct);
                item.Status = "Sent";
                item.SentAt = DateTimeOffset.UtcNow;
                item.LastError = null;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                item.Attempts++;
                item.LastError = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
                if (item.Attempts >= 6) item.Status = "Failed";
                else item.NextAttemptAt = DateTimeOffset.UtcNow.AddMinutes(Math.Min(360, Math.Pow(2, item.Attempts) * 2));
                logger.LogWarning(ex, "Failed to send queued message {MessageId}.", item.Id);
            }
        }
        await db.SaveChangesAsync(ct);
    }
}
