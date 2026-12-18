using SanayiOtoServis.Api.Features;

namespace SanayiOtoServis.Tests;

public sealed class NotificationTemplateTests
{
    private static readonly Dictionary<string, string?> Values = new()
    {
        ["shop"] = "Yılmaz Oto",
        ["customer"] = "Ayşe Yılmaz",
        ["plate"] = "34 ABC 123",
        ["date"] = "12.12.2026",
        ["time"] = "09:30",
        ["reason"] = "Periyodik bakım",
        ["phone"] = "0212 000 00 00"
    };

    [Fact]
    public void Render_ReplacesKnownTokens()
    {
        var rendered = NotificationTemplates.Render(NotificationTemplates.AppointmentSms, Values);
        Assert.Contains("Yılmaz Oto", rendered);
        Assert.Contains("12.12.2026", rendered);
        Assert.Contains("09:30", rendered);
        Assert.Contains("34 ABC 123", rendered);
        Assert.DoesNotContain("{", rendered);
    }

    [Fact]
    public void Render_LeavesUnknownTokensVisible()
    {
        Assert.Equal("Merhaba {bilinmeyen}", NotificationTemplates.Render("Merhaba {bilinmeyen}", Values));
    }

    [Fact]
    public void Render_ReplacesKnownButEmptyTokensWithNothing()
    {
        var values = new Dictionary<string, string?> { ["phoneLine"] = "" };
        Assert.Equal("İletişim:", NotificationTemplates.Render("İletişim:{phoneLine}", values));
    }
}
