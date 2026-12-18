using SanayiOtoServis.Api.Features;

namespace SanayiOtoServis.Tests;

public sealed class WarrantyRuleTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 11, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Active_WhenDateAndMileageAreWithinLimits()
    {
        Assert.True(Warranty.IsActive(Now.AddDays(30), 10_000, 120_000, 129_000, Now));
    }

    [Fact]
    public void Expired_WhenEndDatePassed()
    {
        Assert.False(Warranty.IsActive(Now.AddDays(-1), null, null, null, Now));
    }

    [Fact]
    public void Expired_WhenMileageLimitReachedRelativeToDelivery()
    {
        Assert.False(Warranty.IsActive(null, 10_000, 120_000, 130_000, Now));
        Assert.False(Warranty.IsActive(null, 10_000, 120_000, 130_500, Now));
    }

    [Fact]
    public void UnknownMileageOrStart_CannotExpireByMileage()
    {
        Assert.True(Warranty.IsActive(null, 10_000, 120_000, null, Now));
        Assert.True(Warranty.IsActive(null, 10_000, null, 250_000, Now));
    }

    [Fact]
    public void OpenEndedWarranty_StaysActive()
    {
        Assert.True(Warranty.IsActive(null, null, null, 250_000, Now));
    }
}
