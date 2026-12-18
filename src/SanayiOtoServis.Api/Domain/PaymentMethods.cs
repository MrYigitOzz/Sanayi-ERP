namespace SanayiOtoServis.Api.Domain;

/// <summary>
/// Payment method codes shared by cash entries, work-order collections and the day-close report.
/// "Unspecified" is only used for legacy rows created before methods were recorded.
/// </summary>
public static class PaymentMethods
{
    public const string Cash = "Cash";
    public const string Card = "Card";
    public const string Transfer = "Transfer";
    public const string Other = "Other";
    public const string Unspecified = "Unspecified";

    public static readonly string[] All = [Cash, Card, Transfer, Other];

    public static bool IsValid(string? value) => value is not null && All.Contains(value, StringComparer.Ordinal);

    public static string Normalize(string? value) => IsValid(value) ? value! : Unspecified;

    public static string LabelOf(string? value) => Normalize(value) switch
    {
        Cash => "Nakit",
        Card => "Kart",
        Transfer => "Havale / EFT",
        Other => "Diğer",
        _ => "Belirtilmedi"
    };
}
