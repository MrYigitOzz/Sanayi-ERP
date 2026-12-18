namespace SanayiOtoServis.Api.Domain;

/// <summary>Pure purchase-order calculations shared by the endpoint and its tests.</summary>
public static class PurchaseOrderRules
{
    public static decimal Outstanding(decimal quantity, decimal received) => Math.Max(0, quantity - received);

    public static string StatusAfterReceive(IEnumerable<(decimal Quantity, decimal Received)> lines) =>
        lines.All(line => line.Received >= line.Quantity) ? "Received" : "Partial";
}
