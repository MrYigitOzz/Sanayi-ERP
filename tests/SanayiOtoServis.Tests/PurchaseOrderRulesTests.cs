using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Tests;

public sealed class PurchaseOrderRulesTests
{
    [Fact]
    public void Outstanding_NeverGoesBelowZero()
    {
        Assert.Equal(4, PurchaseOrderRules.Outstanding(10, 6));
        Assert.Equal(0, PurchaseOrderRules.Outstanding(10, 10));
        Assert.Equal(0, PurchaseOrderRules.Outstanding(10, 12));
    }

    [Fact]
    public void StatusAfterReceive_IsPartialUntilEveryLineArrives()
    {
        Assert.Equal("Partial", PurchaseOrderRules.StatusAfterReceive([(5, 5), (3, 1)]));
        Assert.Equal("Received", PurchaseOrderRules.StatusAfterReceive([(5, 5), (3, 3)]));
    }
}
