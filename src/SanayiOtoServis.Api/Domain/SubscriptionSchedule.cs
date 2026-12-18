namespace SanayiOtoServis.Api.Domain;

/// <summary>
/// Shared billing calendar used by the API's subscription schedule and the background billing
/// worker. Monthly plans keep the existing fifth-of-month renewal day; yearly plans renew on the
/// trial-end anniversary so a single invoice covers a full year.
/// </summary>
public static class SubscriptionSchedule
{
    private static readonly TimeZoneInfo Istanbul = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");

    public static bool IsYearly(Subscription subscription) =>
        string.Equals(subscription.BillingCycle, "Yearly", StringComparison.OrdinalIgnoreCase);

    public static DateOnly TrialEnd(Subscription subscription) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(subscription.TrialEndsAt, Istanbul).DateTime);

    /// <summary>
    /// End of the service period that contains <paramref name="today"/>. Period boundaries are
    /// start-inclusive and end-exclusive, so a request made on the renewal day already belongs to
    /// the next period. This is the date a deferred downgrade becomes effective.
    /// </summary>
    public static DateOnly CurrentPeriodEnd(Subscription subscription, DateOnly today, DateOnly? latestPeriodEnd)
    {
        if (latestPeriodEnd is DateOnly latestEnd)
        {
            if (today < latestEnd) return latestEnd;
            var cursor = latestEnd;
            for (var i = 0; i < 240; i++)
            {
                var next = NextPeriod(subscription, cursor);
                if (today < next.End) return next.End;
                cursor = next.End;
            }
            return cursor;
        }

        var first = FirstPeriod(subscription);
        if (today < first.End) return first.End;
        var start = first.End;
        for (var i = 0; i < 240; i++)
        {
            var next = NextPeriod(subscription, start);
            if (today < next.End) return next.End;
            start = next.End;
        }
        return start;
    }

    public static (DateOnly Start, DateOnly End, DateOnly Due) FirstPeriod(Subscription subscription)
    {
        var start = TrialEnd(subscription);
        if (IsYearly(subscription)) return (start, start.AddYears(1), start);
        var due = FirstDueDate(subscription.TrialEndsAt);
        var end = due == start ? NextFifth(due) : due;
        if (end == start) end = NextFifth(end);
        return (start, end, due);
    }

    public static (DateOnly Start, DateOnly End, DateOnly Due) NextPeriod(Subscription subscription, DateOnly previousEnd)
    {
        if (IsYearly(subscription)) return (previousEnd, previousEnd.AddYears(1), previousEnd);
        var end = NextFifth(previousEnd);
        return (previousEnd, end, end);
    }

    public static decimal FirstPeriodAmount(Subscription subscription, DateOnly start, DateOnly end)
    {
        if (IsYearly(subscription)) return subscription.MonthlyPrice;
        if (start.Day == 5 && start == end) return subscription.MonthlyPrice;
        var previousFifth = PreviousFifth(end);
        var cycleDays = Math.Max(1, end.DayNumber - previousFifth.DayNumber);
        var remainingDays = Math.Max(0, end.DayNumber - start.DayNumber);
        return Math.Round(subscription.MonthlyPrice * remainingDays / cycleDays, 2, MidpointRounding.AwayFromZero);
    }

    public static DateOnly FirstDueDate(DateTimeOffset trialEnd)
    {
        var date = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(trialEnd, Istanbul).DateTime);
        return date.Day <= 5
            ? new DateOnly(date.Year, date.Month, 5)
            : new DateOnly(date.AddMonths(1).Year, date.AddMonths(1).Month, 5);
    }

    public static DateOnly NextFifth(DateOnly from) =>
        from.Day < 5
            ? new DateOnly(from.Year, from.Month, 5)
            : new DateOnly(from.AddMonths(1).Year, from.AddMonths(1).Month, 5);

    public static DateOnly PreviousFifth(DateOnly from) =>
        from.Day > 5
            ? new DateOnly(from.Year, from.Month, 5)
            : new DateOnly(from.AddMonths(-1).Year, from.AddMonths(-1).Month, 5);

    public static DateTimeOffset EndOfIstanbulDay(DateOnly date)
    {
        var local = date.ToDateTime(new TimeOnly(23, 59, 59), DateTimeKind.Unspecified);
        // Npgsql only accepts UTC offsets for timestamp with time zone parameters.
        return new DateTimeOffset(local, Istanbul.GetUtcOffset(local)).ToUniversalTime();
    }
}
