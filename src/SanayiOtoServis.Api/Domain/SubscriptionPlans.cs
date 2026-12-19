namespace SanayiOtoServis.Api.Domain;

public sealed record SubscriptionPlan(
    string Code,
    string Name,
    decimal MonthlyPrice,
    decimal YearlyPrice,
    string Currency,
    string Description,
    string[] Features,
    int? MaxUsers);

/// <summary>
/// Single source of truth for the subscription plans offered by the platform. List prices are
/// stored on each subscription as <see cref="Subscription.BaseMonthlyPrice"/> so historical
/// discounts remain auditable even if this catalog changes later. For yearly subscriptions the
/// stored base and charged amount represent the yearly period price.
/// </summary>
public static class SubscriptionPlans
{
    public const string WorkOrders = "workOrders";
    public const string Customers = "customers";
    public const string Inventory = "inventory";
    public const string Appointments = "appointments";
    public const string Finance = "finance";
    public const string Team = "team";
    public const string Portal = "portal";
    public const string Reports = "reports";
    public const string MultiBranch = "multiBranch";
    public const string PrioritySupport = "prioritySupport";

    public static readonly string[] KnownFeatures = [WorkOrders, Customers, Inventory, Appointments, Finance, Team, Portal, Reports, MultiBranch, PrioritySupport];

    private static readonly string[] StarterFeatures = [WorkOrders, Customers];
    private static readonly string[] ProfessionalFeatures = [.. StarterFeatures, Inventory, Appointments, Finance, Team, Portal];
    private static readonly string[] EnterpriseFeatures = [.. ProfessionalFeatures, Reports, MultiBranch, PrioritySupport];

    public static readonly SubscriptionPlan[] BuiltIn =
    [
        new("starter", "Başlangıç", 1490m, 14900m, "TRY", "Tek servis, iş emri ve müşteri yönetimi", StarterFeatures, 1),
        new("professional", "Profesyonel", 2990m, 29900m, "TRY", "Ekip, stok, randevu, finans ve araç sahibi portalı", ProfessionalFeatures, 10),
        new("enterprise", "Kurumsal", 5990m, 59900m, "TRY", "Gelişmiş raporlar; çoklu şube ve öncelikli destek yakında", EnterpriseFeatures, null)
    ];

    private static SubscriptionPlan[]? _catalog;

    /// <summary>
    /// Active catalog. The platform console replaces this snapshot from the database at
    /// startup (and after an edit); tests and early startup fall back to the built-in list.
    /// The app runs as a single API instance, so a process-wide snapshot is enough.
    /// </summary>
    public static IReadOnlyList<SubscriptionPlan> All => _catalog ?? BuiltIn;

    public static void UseCatalog(IEnumerable<SubscriptionPlan> plans)
    {
        var list = plans.ToArray();
        _catalog = list.Length == 0 ? null : list;
    }

    public static void UseDefaults() => _catalog = null;

    public static SubscriptionPlan? Find(string? code) =>
        All.FirstOrDefault(x => string.Equals(x.Code, code, StringComparison.OrdinalIgnoreCase));

    public static string? NameOf(string? code) => Find(code)?.Name;

    public static string[] FeaturesFor(string? code) => (Find(code) ?? All[0]).Features;

    public static int? MaxUsersFor(string? code) => (Find(code) ?? All[0]).MaxUsers;

    public static int RankOf(string? code)
    {
        for (var index = 0; index < All.Count; index++)
            if (string.Equals(All[index].Code, code, StringComparison.OrdinalIgnoreCase)) return index;
        return 0;
    }

    public static bool HasFeature(string? code, string feature) =>
        FeaturesFor(code).Contains(feature, StringComparer.OrdinalIgnoreCase);

    public static string NormalizeCycle(string? billingCycle) =>
        string.Equals(billingCycle, "Yearly", StringComparison.OrdinalIgnoreCase) ? "Yearly" : "Monthly";

    public static decimal MonthlyEquivalent(decimal periodPrice, string? billingCycle) =>
        NormalizeCycle(billingCycle) == "Yearly"
            ? Math.Round(periodPrice / 12m, 2, MidpointRounding.AwayFromZero)
            : periodPrice;

    public static decimal PriceFor(string? code, string? billingCycle)
    {
        var plan = Find(code) ?? All[0];
        return NormalizeCycle(billingCycle) == "Yearly" ? plan.YearlyPrice : plan.MonthlyPrice;
    }

    public static string CycleLabel(string? billingCycle) => NormalizeCycle(billingCycle) == "Yearly" ? "yıl" : "ay";
}
