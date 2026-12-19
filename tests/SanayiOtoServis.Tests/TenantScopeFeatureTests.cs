using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Tests;

public sealed class TenantScopeFeatureTests
{
    [Fact]
    public void OverrideOn_EnablesFeatureOutsidePlan()
    {
        var scope = new TenantScope { FeatureOverrides = new(StringComparer.OrdinalIgnoreCase) { [SubscriptionPlans.Reports] = true } };
        Assert.False(SubscriptionPlans.HasFeature("professional", SubscriptionPlans.Reports));
        Assert.True(scope.HasFeature("professional", SubscriptionPlans.Reports));
    }

    [Fact]
    public void OverrideOff_DisablesFeatureInsidePlan()
    {
        var scope = new TenantScope { FeatureOverrides = new(StringComparer.OrdinalIgnoreCase) { [SubscriptionPlans.Inventory] = false } };
        Assert.True(SubscriptionPlans.HasFeature("professional", SubscriptionPlans.Inventory));
        Assert.False(scope.HasFeature("professional", SubscriptionPlans.Inventory));
    }

    [Fact]
    public void NoOverride_FollowsThePlan()
    {
        var scope = new TenantScope();
        Assert.True(scope.HasFeature("enterprise", SubscriptionPlans.Reports));
        Assert.False(scope.HasFeature("starter", SubscriptionPlans.Inventory));
    }
}
