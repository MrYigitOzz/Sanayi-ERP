namespace SanayiOtoServis.Api.Domain;

/// <summary>
/// Pure calculation helpers shared by the reports endpoint and its tests. Keeping the
/// rounding rules here makes the numbers on the screen and in the CSV export identical.
/// </summary>
public static class ReportMath
{
    public static decimal MarginPercent(decimal revenue, decimal profit) =>
        revenue <= 0 ? 0 : Math.Round(profit / revenue * 100m, 1, MidpointRounding.AwayFromZero);

    public static decimal ReturnRate(int returning, int active) =>
        active <= 0 ? 0 : Math.Round((decimal)returning / active * 100m, 1, MidpointRounding.AwayFromZero);

    public static decimal AverageOrderValue(decimal totalRevenue, int orderCount) =>
        orderCount <= 0 ? 0 : Math.Round(totalRevenue / orderCount, 2, MidpointRounding.AwayFromZero);
}
