using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Tests;

public sealed class PurchaseApprovalTests
{
    [Fact]
    public void NoLimit_AllowsAnyApprover()
    {
        Assert.True(PurchaseApproval.CanApprove(50_000, 0, "Manager"));
    }

    [Fact]
    public void BelowLimit_AllowsManager()
    {
        Assert.True(PurchaseApproval.CanApprove(999, 1_000, "Manager"));
    }

    [Fact]
    public void AtOrAboveLimit_RequiresOwner()
    {
        Assert.False(PurchaseApproval.CanApprove(1_000, 1_000, "Manager"));
        Assert.False(PurchaseApproval.CanApprove(1_500, 1_000, "Manager"));
        Assert.True(PurchaseApproval.CanApprove(1_500, 1_000, "Owner"));
    }
}
