using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Tests;

public sealed class ReportMathTests
{
    [Theory]
    [InlineData(1000, 250, 25)]
    [InlineData(300, 100, 33.3)]
    [InlineData(999, -1, -0.1)]
    public void MarginPercent_IsRoundedToOneDecimal(decimal revenue, decimal profit, decimal expected)
    {
        Assert.Equal(expected, ReportMath.MarginPercent(revenue, profit));
    }

    [Fact]
    public void MarginPercent_IsZeroWithoutRevenue()
    {
        Assert.Equal(0, ReportMath.MarginPercent(0, 100));
    }

    [Theory]
    [InlineData(3, 8, 37.5)]
    [InlineData(1, 2, 50)]
    [InlineData(5, 5, 100)]
    public void ReturnRate_IsShareOfReturningCustomers(int returning, int active, decimal expected)
    {
        Assert.Equal(expected, ReportMath.ReturnRate(returning, active));
    }

    [Fact]
    public void ReturnRate_IsZeroWithoutCustomers()
    {
        Assert.Equal(0, ReportMath.ReturnRate(0, 0));
    }

    [Fact]
    public void AverageOrderValue_RoundsToCents()
    {
        Assert.Equal(333.33m, ReportMath.AverageOrderValue(1000m, 3));
        Assert.Equal(0m, ReportMath.AverageOrderValue(1000m, 0));
    }
}
