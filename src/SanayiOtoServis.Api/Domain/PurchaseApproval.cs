namespace SanayiOtoServis.Api.Domain;

/// <summary>
/// Purchase order approval rules: above the configured limit only the business owner
/// may approve, so a manager cannot sign off a large order alone.
/// </summary>
public static class PurchaseApproval
{
    public static bool CanApprove(decimal orderTotal, decimal approvalLimit, string? membershipRole) =>
        approvalLimit <= 0
        || orderTotal < approvalLimit
        || string.Equals(membershipRole, "Owner", StringComparison.OrdinalIgnoreCase);
}
