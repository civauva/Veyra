namespace Veyra.Ingestion.Browser;

/// <summary>
/// Shortens a user agent to the browser and its major version (ADR 0038), such as <c>Chrome 131</c>. The full string,
/// with its operating system, device, and build numbers, helps tell visitors apart; the browser alone is what a fix
/// needs.
/// </summary>
internal static class UserAgents
{
    // Checked in order: Edge and Opera also name Chrome, and Chrome also names Safari.
    private static readonly (string Token, string Browser)[] _browsers =
    [
        ("Edg/", "Edge"),
        ("OPR/", "Opera"),
        ("Firefox/", "Firefox"),
        ("Chrome/", "Chrome"),
        ("CriOS/", "Chrome"),
        ("FxiOS/", "Firefox"),
    ];

    /// <summary>Returns the browser and its major version, or <c>Other</c>.</summary>
    /// <param name="userAgent">The user agent as the browser sent it.</param>
    /// <returns>For example <c>Firefox 133</c>.</returns>
    public static string Shorten(string userAgent)
    {
        ArgumentNullException.ThrowIfNull(userAgent);

        foreach (var (token, browser) in _browsers)
        {
            if (MajorAfter(userAgent, token) is { } major)
            {
                return $"{browser} {major}";
            }
        }

        // Safari names its own version in Version/, and its WebKit build in Safari/.
        if (userAgent.Contains("Safari/", StringComparison.Ordinal) && MajorAfter(userAgent, "Version/") is { } safari)
        {
            return $"Safari {safari}";
        }

        return "Other";
    }

    private static string? MajorAfter(string userAgent, string token)
    {
        var start = userAgent.IndexOf(token, StringComparison.Ordinal);

        if (start < 0)
        {
            return null;
        }

        var digits = userAgent.AsSpan(start + token.Length);
        var length = 0;

        while (length < digits.Length && length < 5 && char.IsAsciiDigit(digits[length]))
        {
            length++;
        }

        return length == 0 ? null : digits[..length].ToString();
    }
}
