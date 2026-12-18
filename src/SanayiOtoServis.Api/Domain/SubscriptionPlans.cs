namespace SanayiOtoServis.Api.Domain;

public sealed record SubscriptionPlan(string Code, string Name, decimal MonthlyPrice, string Currency, string Description);

/// <summary>
/// Single source of truth for the subscription plans offered by the platform. List prices are
/// stored on each subscription as <see cref="Subscription.BaseMonthlyPrice"/> so historical
/// discounts remain auditable even if this catalog changes later.
/// </summary>
public static class SubscriptionPlans
{
    public static readonly SubscriptionPlan[] All =
    [
        new("starter", "Başlangıç", 1490m, "TRY", "Tek servis, iş emri ve müşteri yönetimi"),
        new("professional", "Profesyonel", 2990m, "TRY", "Ekip, stok, randevu ve araç sahibi portalı"),
        new("enterprise", "Kurumsal", 5990m, "TRY", "Çoklu şube, gelişmiş raporlar ve öncelikli destek")
    ];

    public static SubscriptionPlan? Find(string? code) =>
        All.FirstOrDefault(x => string.Equals(x.Code, code, StringComparison.OrdinalIgnoreCase));

    public static string? NameOf(string? code) => Find(code)?.Name;
}
