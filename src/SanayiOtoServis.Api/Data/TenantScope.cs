using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Data;

public sealed class TenantScope
{
    public Guid? TenantId { get; set; }
    public Guid? UserId { get; set; }
    /// <summary>Selected branch; null means "all branches" for a privileged user.</summary>
    public Guid? BranchId { get; set; }
    /// <summary>Branch used for writes and day-close when the user views all branches.</summary>
    public Guid? DefaultBranchId { get; set; }
    public HashSet<Guid> AllowedBranchIds { get; set; } = [];
    public Guid? OperationBranchId => BranchId ?? DefaultBranchId;
    /// <summary>Platform feature overrides for the current tenant (feature code → enabled).</summary>
    public Dictionary<string, bool> FeatureOverrides { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Override wins over the plan; without an override the plan decides.</summary>
    public bool HasFeature(string? planCode, string feature) =>
        FeatureOverrides.TryGetValue(feature, out var enabled) ? enabled : SubscriptionPlans.HasFeature(planCode, feature);
}
