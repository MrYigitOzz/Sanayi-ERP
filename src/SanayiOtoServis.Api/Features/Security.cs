using System.Security.Cryptography;
using System.Text;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Double-submit CSRF protection for cookie-authenticated API calls. The cookie is
/// readable by the SPA (not HttpOnly), while the server compares it with a request
/// header. An attacker on another origin cannot read the cookie or set the header.
/// </summary>
public static class Csrf
{
    public const string CookieName = "oto-servis-csrf";
    public const string HeaderName = "X-CSRF-Token";
    public const string CookiePath = "/";

    public static string NewToken() =>
        Convert.ToHexString(RandomNumberGenerator.GetBytes(32));

    public static void EnsureCookie(HttpContext http)
    {
        if (http.Request.Cookies.ContainsKey(CookieName)) return;
        RotateCookie(http);
    }

    public static void RotateCookie(HttpContext http) =>
        http.Response.Cookies.Append(CookieName, NewToken(), new CookieOptions
        {
            HttpOnly = false,
            SameSite = SameSiteMode.Lax,
            Secure = http.Request.IsHttps,
            Path = CookiePath,
            IsEssential = true,
            MaxAge = TimeSpan.FromDays(14)
        });

    public static bool IsValid(HttpContext http)
    {
        var cookie = http.Request.Cookies[CookieName];
        var header = http.Request.Headers[HeaderName].ToString();
        if (string.IsNullOrWhiteSpace(cookie) || string.IsNullOrWhiteSpace(header)) return false;
        return CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(cookie),
            Encoding.UTF8.GetBytes(header));
    }

    public static void Clear(HttpContext http) =>
        http.Response.Cookies.Delete(CookieName, new CookieOptions
        {
            Path = CookiePath,
            SameSite = SameSiteMode.Lax,
            Secure = http.Request.IsHttps
        });
}
