namespace SanayiOtoServis.Api.Domain;

/// <summary>
/// Quantity suggestion for a low-stock part. The target is twice the reorder level (or one
/// unit when no level is configured) so receiving the suggestion takes the part out of the
/// "low stock" band instead of leaving it exactly on the threshold.
/// </summary>
public static class PurchasePlanning
{
    public const int MaxSuggestion = 100_000;

    public static int SuggestedQuantity(decimal quantityOnHand, decimal reorderLevel)
    {
        var target = Math.Max(reorderLevel * 2, reorderLevel + 1);
        var needed = target - quantityOnHand;
        if (needed <= 0) return 0;
        return (int)Math.Min(MaxSuggestion, Math.Ceiling(needed));
    }
}
