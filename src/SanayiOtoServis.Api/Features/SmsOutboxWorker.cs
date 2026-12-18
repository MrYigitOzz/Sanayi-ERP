using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Outbound SMS adapter. The shop connects its own SMS provider through a webhook, so the
/// application never stores provider-specific API shapes or credentials in the database.
/// </summary>
public interface ISmsSender
{
    bool IsConfigured { get; }
    Task SendAsync(string to, string body, CancellationToken cancellationToken);
}

public sealed class WebhookSmsSender(IHttpClientFactory httpFactory, IConfiguration configuration) : ISmsSender
{
    public bool IsConfigured => !string.IsNullOrWhiteSpace(configuration["SMS_WEBHOOK_URL"]);

    public async Task SendAsync(string to, string body, CancellationToken cancellationToken)
    {
        var url = configuration["SMS_WEBHOOK_URL"];
        if (string.IsNullOrWhiteSpace(url)) throw new InvalidOperationException("SMS sağlayıcı adresi tanımlı değil.");
        using var request = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(new { to, message = body, header = configuration["SMS_HEADER"] })
        };
        var token = configuration["SMS_WEBHOOK_TOKEN"];
        if (!string.IsNullOrWhiteSpace(token))
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        using var response = await httpFactory.CreateClient("sms").SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"SMS sağlayıcısı {(int)response.StatusCode} yanıtı döndü.");
    }
}

/// <summary>
/// Delivers queued SMS rows with the same retry/backoff behaviour as the e-mail outbox.
/// When no provider webhook is configured the rows stay queued instead of being lost.
/// </summary>
public sealed class SmsOutboxWorker(IServiceScopeFactory scopes, ISmsSender sender, ILogger<SmsOutboxWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(2));
        do
        {
            try { await DispatchAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "SMS outbox dispatch failed."); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task DispatchAsync(CancellationToken ct)
    {
        if (!sender.IsConfigured) return;
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var pending = await db.SmsOutbox.IgnoreQueryFilters()
            .Where(x => x.Status == "Queued" && (x.NextAttemptAt == null || x.NextAttemptAt <= DateTimeOffset.UtcNow))
            .OrderBy(x => x.CreatedAt).Take(20).ToListAsync(ct);
        foreach (var item in pending)
        {
            try
            {
                await sender.SendAsync(item.To, item.Body, ct);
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
                logger.LogWarning(ex, "Failed to send queued SMS {MessageId}.", item.Id);
            }
        }
        await db.SaveChangesAsync(ct);
    }
}
