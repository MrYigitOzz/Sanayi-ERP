using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Tests;

public sealed class PaymentMethodTests
{
    [Theory]
    [InlineData("Cash", "Nakit")]
    [InlineData("Card", "Kart")]
    [InlineData("Transfer", "Havale / EFT")]
    [InlineData("Other", "Diğer")]
    [InlineData(null, "Belirtilmedi")]
    [InlineData("SomethingElse", "Belirtilmedi")]
    public void LabelOf_UsesKnownMethodsAndFallsBack(string? method, string expected)
    {
        Assert.Equal(expected, PaymentMethods.LabelOf(method));
    }

    [Fact]
    public void Normalize_OnlyKeepsSupportedCodes()
    {
        foreach (var method in PaymentMethods.All)
            Assert.Equal(method, PaymentMethods.Normalize(method));
        Assert.Equal(PaymentMethods.Unspecified, PaymentMethods.Normalize(null));
        Assert.Equal(PaymentMethods.Unspecified, PaymentMethods.Normalize("cash"));
    }
}
