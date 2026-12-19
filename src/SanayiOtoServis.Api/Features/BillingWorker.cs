using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public sealed class BillingWorker(IServiceScopeFactory scopes, ILogger<BillingWorker> logger, IPaymentGateway paymentGateway) : BackgroundService
{
    private static readonly TimeZoneInfo Istanbul = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try { await ProcessAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Billing worker pass failed."); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task ProcessAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, Istanbul).DateTime);
        var subscriptions = await db.Subscriptions.IgnoreQueryFilters().Where(x => x.Status != SubscriptionStatus.Cancelled).ToListAsync(ct);
        foreach (var subscription in subscriptions)
        {
            await QueueReminderIfDue(db, subscription, now, today, ct);
            await CreateDueInvoices(db, subscription, now, today, ct, paymentGateway);
            await ApplyPendingPlanChangeIfDue(db, subscription, today, ct);
            await ApplyReadOnlyState(db, subscription, now, ct);
        }
        await db.SaveChangesAsync(ct);
    }

    private static async Task QueueReminderIfDue(AppDbContext db, Subscription subscription, DateTimeOffset now, DateOnly today, CancellationToken ct)
    {
        if (subscription.MonthlyPrice <= 0) return;
        var latest = await db.BillingPeriods.IgnoreQueryFilters().Where(x => x.SubscriptionId == subscription.Id).OrderByDescending(x => x.EndsOn).FirstOrDefaultAsync(ct);
        if (latest is not null && !await db.Invoices.IgnoreQueryFilters().AnyAsync(x => x.BillingPeriodId == latest.Id && x.Status == InvoiceStatus.Paid, ct)) return;
        var next = latest is null
            ? SubscriptionSchedule.FirstPeriod(subscription)
            : SubscriptionSchedule.NextPeriod(subscription, latest.EndsOn);
        var pendingApplies = subscription.PendingEffectiveOn is DateOnly pendingEffective
            && !string.IsNullOrWhiteSpace(subscription.PendingPlanCode)
            && pendingEffective <= next.Start;
        if (pendingApplies)
        {
            var pendingCycle = SubscriptionPlans.NormalizeCycle(subscription.PendingBillingCycle);
            var pendingEnd = pendingCycle == "Yearly"
                ? next.Start.AddYears(1)
                : SubscriptionSchedule.NextFifth(next.Start);
            // Yearly periods are billed at their start; monthly periods at their end.
            next = pendingCycle == "Yearly"
                ? (next.Start, pendingEnd, next.Start)
                : (next.Start, pendingEnd, pendingEnd);
        }
        var due = next.Due;
        var yearly = pendingApplies
            ? SubscriptionPlans.NormalizeCycle(subscription.PendingBillingCycle) == "Yearly"
            : SubscriptionSchedule.IsYearly(subscription);

        var isReminderDay = yearly
            ? today == due.AddDays(-7)
            : today.Day == 1 && due == new DateOnly(today.Year, today.Month, 5);
        var trialEndingReminderDay = subscription.Status == SubscriptionStatus.Trial
            && SubscriptionSchedule.TrialEnd(subscription) == today;
        if (!isReminderDay && !trialEndingReminderDay) return;

        var owner = await (from membership in db.Memberships.IgnoreQueryFilters()
                           join user in db.Users on membership.UserId equals user.Id
                           where membership.TenantId == subscription.TenantId && membership.Role == "Owner" && membership.IsActive
                           orderby membership.CreatedAt
                           select user).FirstOrDefaultAsync(ct);
        if (owner is null) return;
        var key = $"billing-reminder:{subscription.Id}:{due:yyyyMMdd}";
        if (await db.EmailOutbox.IgnoreQueryFilters().AnyAsync(x => x.TenantId == subscription.TenantId && x.IdempotencyKey == key, ct)) return;
        var amount = pendingApplies
            ? subscription.PendingMonthlyPrice ?? subscription.MonthlyPrice
            : subscription.MonthlyPrice;
        var cycleName = yearly ? "Yıllık" : "Aylık";
        db.EmailOutbox.Add(new EmailOutbox
        {
            TenantId = subscription.TenantId, To = owner.Email, IdempotencyKey = key,
            Subject = "Sanayi Oto Servis ERP abonelik yenileme hatırlatması",
            Body = $"Merhaba {owner.DisplayName}, aboneliğiniz {due:dd.MM.yyyy} tarihinde yenilenecektir. {cycleName} paket tutarı: {amount:N2} {subscription.Currency}."
        });
    }

    private static async Task CreateDueInvoices(AppDbContext db, Subscription subscription, DateTimeOffset now, DateOnly today, CancellationToken ct, IPaymentGateway paymentGateway)
    {
        // TrialEndsAt only pauses billing while the subscription is actually in the trial
        // state; an Active subscription with a leftover future date must still be invoiced.
        if (subscription.Status == SubscriptionStatus.Trial && now < subscription.TrialEndsAt) return;
        if (subscription.MonthlyPrice <= 0)
        {
            subscription.Status = SubscriptionStatus.Active;
            return;
        }
        for (var pass = 0; pass < 24; pass++)
        {
            var latest = await db.BillingPeriods.IgnoreQueryFilters().Where(x => x.SubscriptionId == subscription.Id).OrderByDescending(x => x.EndsOn).FirstOrDefaultAsync(ct);
            DateOnly start;
            DateOnly end;
            DateOnly invoiceDueDate;
            decimal amount;
            if (latest is null)
            {
                if (subscription.PendingEffectiveOn is DateOnly pendingFirst
                    && pendingFirst <= today
                    && pendingFirst <= SubscriptionSchedule.FirstPeriod(subscription).Start)
                    ApplyPendingPlanChange(db, subscription);
                if (subscription.MonthlyPrice <= 0)
                {
                    subscription.Status = SubscriptionStatus.Active;
                    return;
                }
                (start, end, invoiceDueDate) = SubscriptionSchedule.FirstPeriod(subscription);
                if (invoiceDueDate > today) break;
                amount = SubscriptionSchedule.FirstPeriodAmount(subscription, start, end);
            }
            else
            {
                // The period that ends on the pending effective date must be invoiced with the
                // current plan first. Only then may the new plan/cycle drive the next period.
                if (!await db.Invoices.IgnoreQueryFilters().AnyAsync(x => x.BillingPeriodId == latest.Id, ct)) break;
                if (subscription.PendingEffectiveOn is DateOnly pending
                    && pending <= today
                    && pending <= latest.EndsOn)
                {
                    ApplyPendingPlanChange(db, subscription);
                    // A plan whose price is fully discounted must not produce zero-amount invoices;
                    // they would otherwise age into an unnecessary read-only state.
                    if (subscription.MonthlyPrice <= 0)
                    {
                        subscription.Status = SubscriptionStatus.Active;
                        return;
                    }
                }
                if (!await db.Invoices.IgnoreQueryFilters().AnyAsync(x => x.BillingPeriodId == latest.Id && x.Status == InvoiceStatus.Paid, ct)) break;
                (start, end, invoiceDueDate) = SubscriptionSchedule.NextPeriod(subscription, latest.EndsOn);
                if (invoiceDueDate > today) break;
                amount = subscription.MonthlyPrice;
            }

            var idempotency = $"subscription:{subscription.Id}:{start:yyyyMMdd}:{end:yyyyMMdd}";
            if (await db.BillingPeriods.IgnoreQueryFilters().AnyAsync(x => x.TenantId == subscription.TenantId && x.IdempotencyKey == idempotency, ct)) break;
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var period = new BillingPeriod { TenantId = subscription.TenantId, SubscriptionId = subscription.Id, StartsOn = start, EndsOn = end, Amount = amount, Currency = subscription.Currency, IdempotencyKey = idempotency };
            var invoice = new Invoice { TenantId = subscription.TenantId, SubscriptionId = subscription.Id, BillingPeriodId = period.Id, PlanCode = subscription.PlanCode, Number = $"SA-{invoiceDueDate:yyyyMMdd}-{subscription.Id.ToString("N")[..8].ToUpperInvariant()}", Amount = amount, Currency = subscription.Currency, IssuedAt = now, DueAt = SubscriptionSchedule.EndOfIstanbulDay(invoiceDueDate) };
            var payment = new Payment { TenantId = subscription.TenantId, InvoiceId = invoice.Id, Amount = amount, Currency = subscription.Currency, IdempotencyKey = $"payment:{idempotency}" };
            db.BillingPeriods.Add(period);
            db.Invoices.Add(invoice);
            db.Payments.Add(payment);
            var attempt = new PaymentAttempt { TenantId = subscription.TenantId, PaymentId = payment.Id, AttemptNumber = 1, Status = paymentGateway.IsConfigured ? "CheckoutPending" : "ProviderNotConfigured" };
            db.PaymentAttempts.Add(attempt);
            subscription.Status = SubscriptionStatus.PastDue;
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            if (paymentGateway.IsConfigured)
            {
                var checkout = await paymentGateway.CreateCheckoutAsync(invoice, payment, ct);
                attempt.Status = checkout is null ? "CheckoutUnavailable" : "CheckoutReady";
                attempt.ProviderReference = checkout?.ProviderReference;
                attempt.CheckoutUrl = checkout?.CheckoutUrl;
                payment.ProviderReference = checkout?.ProviderReference;
                await db.SaveChangesAsync(ct);
            }
            if (end > today) break;
        }
    }

    private static bool ApplyPendingPlanChange(AppDbContext db, Subscription subscription)
    {
        if (string.IsNullOrWhiteSpace(subscription.PendingPlanCode) || subscription.PendingMonthlyPrice is null) return false;
        var previousPlan = subscription.PlanCode;
        var previousCycle = SubscriptionPlans.NormalizeCycle(subscription.BillingCycle);
        subscription.PlanCode = subscription.PendingPlanCode;
        subscription.BillingCycle = SubscriptionPlans.NormalizeCycle(subscription.PendingBillingCycle);
        subscription.BaseMonthlyPrice = subscription.PendingBaseMonthlyPrice ?? subscription.BaseMonthlyPrice;
        subscription.MonthlyPrice = subscription.PendingMonthlyPrice.Value;
        subscription.PendingPlanCode = null;
        subscription.PendingBillingCycle = null;
        subscription.PendingBaseMonthlyPrice = null;
        subscription.PendingMonthlyPrice = null;
        subscription.PendingEffectiveOn = null;
        db.AuditEvents.Add(new AuditEvent
        {
            TenantId = subscription.TenantId,
            EntityType = "Subscription",
            EntityId = subscription.Id,
            FieldName = "Plan",
            BeforeValue = $"{previousPlan}/{previousCycle}",
            AfterValue = $"{subscription.PlanCode}/{SubscriptionPlans.NormalizeCycle(subscription.BillingCycle)}",
            Reason = "Planlanan plan değişikliği dönem sonunda uygulandı."
        });
        return true;
    }

    private static async Task ApplyPendingPlanChangeIfDue(AppDbContext db, Subscription subscription, DateOnly today, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(subscription.PendingPlanCode)
            || subscription.PendingEffectiveOn is not DateOnly effective
            || effective > today) return;

        var latest = await db.BillingPeriods.IgnoreQueryFilters()
            .Where(x => x.SubscriptionId == subscription.Id)
            .OrderByDescending(x => x.EndsOn)
            .FirstOrDefaultAsync(ct);
        // Wait until the period ending on the effective date has been invoiced. Otherwise the
        // invoice for the elapsed period would be created with the downgraded price.
        if (latest is null)
        {
            if (effective <= today) ApplyPendingPlanChange(db, subscription);
            return;
        }
        if (latest.EndsOn < effective) return;
        if (!await db.Invoices.IgnoreQueryFilters().AnyAsync(x => x.BillingPeriodId == latest.Id, ct)) return;
        ApplyPendingPlanChange(db, subscription);
    }

    private static async Task ApplyReadOnlyState(AppDbContext db, Subscription subscription, DateTimeOffset now, CancellationToken ct)
    {
        if (subscription.Status is SubscriptionStatus.Cancelled or SubscriptionStatus.Trial) return;
        var unpaidPastGrace = await (from invoice in db.Invoices.IgnoreQueryFilters()
                                     where invoice.TenantId == subscription.TenantId && invoice.SubscriptionId == subscription.Id && invoice.Status != InvoiceStatus.Paid && invoice.Status != InvoiceStatus.Void
                                     join payment in db.Payments.IgnoreQueryFilters() on invoice.Id equals payment.InvoiceId into payments
                                     from payment in payments.DefaultIfEmpty()
                                     where invoice.DueAt.AddDays(3) < now && (payment == null || payment.Status != PaymentStatus.Succeeded)
                                     select invoice.Id).AnyAsync(ct);
        if (unpaidPastGrace) subscription.Status = SubscriptionStatus.ReadOnly;
    }

}

public interface IPaymentGateway
{
    bool IsConfigured { get; }
    Task<PaymentCheckout?> CreateCheckoutAsync(Invoice invoice, Payment payment, CancellationToken cancellationToken);
}

public sealed record PaymentCheckout(string ProviderReference, string CheckoutUrl);

public sealed class UnconfiguredPaymentGateway : IPaymentGateway
{
    public bool IsConfigured => false;
    public Task<PaymentCheckout?> CreateCheckoutAsync(Invoice invoice, Payment payment, CancellationToken cancellationToken) => Task.FromResult<PaymentCheckout?>(null);
}

public sealed class PaymentWebhookEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/payments/webhook", async (HttpRequest request, AppDbContext db, IConfiguration config, CancellationToken ct) =>
        {
            var secret = config["PAYMENT_WEBHOOK_SECRET"];
            if (string.IsNullOrWhiteSpace(secret)) return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            const int maxBodyBytes = 64 * 1024;
            if (request.ContentLength is > maxBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            using var bodyBuffer = new MemoryStream();
            var buffer = new byte[8192];
            int read;
            while ((read = await request.Body.ReadAsync(buffer, ct)) > 0)
            {
                if (bodyBuffer.Length + read > maxBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
                await bodyBuffer.WriteAsync(buffer.AsMemory(0, read), ct);
            }
            var body = System.Text.Encoding.UTF8.GetString(bodyBuffer.ToArray());
            var signature = request.Headers["X-Provider-Signature"].ToString();
            var computed = Convert.ToHexString(System.Security.Cryptography.HMACSHA256.HashData(System.Text.Encoding.UTF8.GetBytes(secret), System.Text.Encoding.UTF8.GetBytes(body)));
            if (!System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(System.Text.Encoding.ASCII.GetBytes(computed), System.Text.Encoding.ASCII.GetBytes(signature.ToUpperInvariant()))) return Results.Unauthorized();
            PaymentWebhookRequest? evt;
            try { evt = System.Text.Json.JsonSerializer.Deserialize<PaymentWebhookRequest>(body, new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true }); }
            catch { return Results.BadRequest(); }
            if (evt is null || string.IsNullOrWhiteSpace(evt.EventId) || string.IsNullOrWhiteSpace(evt.Status)) return Results.BadRequest();
            if (await db.PaymentWebhookEvents.AnyAsync(x => x.EventId == evt.EventId)) return Results.Ok(new { duplicate = true });
            var payment = await db.Payments.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == evt.PaymentId);
            if (payment is null) return Results.NotFound();
            var invoice = await db.Invoices.IgnoreQueryFilters().SingleAsync(x => x.Id == payment.InvoiceId);
            var subscription = await db.Subscriptions.IgnoreQueryFilters().SingleAsync(x => x.Id == invoice.SubscriptionId);
            if (evt.Status.Equals("succeeded", StringComparison.OrdinalIgnoreCase))
            {
                payment.Status = PaymentStatus.Succeeded; payment.PaidAt = DateTimeOffset.UtcNow; payment.ProviderReference = evt.ProviderReference;
                invoice.Status = InvoiceStatus.Paid; subscription.Status = SubscriptionStatus.Active;
            }
            else if (evt.Status.Equals("failed", StringComparison.OrdinalIgnoreCase))
            {
                payment.Status = PaymentStatus.Failed; payment.ProviderReference = evt.ProviderReference; subscription.Status = SubscriptionStatus.PastDue;
            }
            else return Results.BadRequest(new { message = "Webhook ödeme durumu desteklenmiyor." });
            db.PaymentWebhookEvents.Add(new PaymentWebhookEvent { EventId = evt.EventId, PaymentId = payment.Id, ReceivedAt = DateTimeOffset.UtcNow });
            var attempt = await db.PaymentAttempts.IgnoreQueryFilters().Where(x => x.PaymentId == payment.Id).OrderByDescending(x => x.AttemptNumber).FirstOrDefaultAsync();
            if (attempt is not null) { attempt.Status = evt.Status; attempt.ProviderReference = evt.ProviderReference; }
            await db.SaveChangesAsync();
            return Results.Ok(new { accepted = true });
        }).AllowAnonymous();
    }
}

public sealed record PaymentWebhookRequest(string EventId, Guid PaymentId, string Status, string? ProviderReference);
