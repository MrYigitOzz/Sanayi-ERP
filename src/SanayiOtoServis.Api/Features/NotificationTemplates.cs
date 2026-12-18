using System.Text.RegularExpressions;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Central notification copy for e-mail and SMS. Templates use {placeholder} tokens; unknown
/// tokens are left untouched so a typo stays visible instead of silently rendering empty text.
/// </summary>
public static class NotificationTemplates
{
    public const string MaintenanceEmailSubject = "{shop} · {plate} bakım hatırlatması";
    public const string MaintenanceEmailBody = """
        Merhaba {customer},

        {plate} plakalı aracınız için önerilen sonraki bakım zamanı yaklaşıyor.

        Bakım notu: {summary}
        Önerilen bakım: {due}

        Randevu oluşturmak için {shop} ile iletişime geçebilirsiniz.{phoneLine}
        {portalLine}
        Bu e-posta, aracınızın servis kaydındaki bakım hatırlatması nedeniyle gönderilmiştir.
        """;
    public const string MaintenanceSms = "{shop}: {plate} aracınızın bakım zamanı yaklaşıyor ({due}). Randevu: {phone}";

    public const string AppointmentEmailSubject = "{shop} · {date} randevu hatırlatması";
    public const string AppointmentEmailBody = """
        Merhaba {customer},

        {plate} plakalı aracınız için {date} günü saat {time} randevunuz var.

        Konu: {reason}

        Randevuya gelemeyecekseniz lütfen {shop} ile iletişime geçin.{phoneLine}
        """;
    public const string AppointmentSms = "{shop}: {date} {time} randevunuz var ({plate}). İptal için: {phone}";

    public static string Render(string template, IReadOnlyDictionary<string, string?> values) =>
        Regex.Replace(template, "\\{(?<key>[a-zA-Z]+)\\}", match =>
            values.TryGetValue(match.Groups["key"].Value, out var value)
                ? value ?? ""
                : match.Value);
}
