using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Data;

public sealed class TenantScope
{
    public Guid? TenantId { get; set; }
    public Guid? UserId { get; set; }
    /// <summary>Platform feature overrides for the current tenant (feature code → enabled).</summary>
    public Dictionary<string, bool> FeatureOverrides { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Override wins over the plan; without an override the plan decides.</summary>
    public bool HasFeature(string? planCode, string feature) =>
        FeatureOverrides.TryGetValue(feature, out var enabled) ? enabled : SubscriptionPlans.HasFeature(planCode, feature);
}
