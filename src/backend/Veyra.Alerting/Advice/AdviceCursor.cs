using System.Buffers.Text;
using System.Globalization;
using System.Text;

namespace Veyra.Alerting.Advice;

/// <summary>
/// Marks where a page of the Advice list ended, so the next page continues right after it (keyset paging), in the
/// order the page was read in.
/// </summary>
/// <param name="Sort">The order of the page.</param>
/// <param name="Severity">The last row's level: 2 for a warning, 1 for advice.</param>
/// <param name="Impact">The last row's impact, or -1 when it has none, as the order ranks it.</param>
/// <param name="Since">When the last row was first found or opened.</param>
/// <param name="Id">The last row's ID, which breaks ties.</param>
internal sealed record AdviceCursor(AdviceSort Sort, int Severity, double Impact, DateTimeOffset Since, string Id)
{
    /// <summary>Turns the cursor into an opaque, URL-safe token for API clients.</summary>
    /// <returns>The token.</returns>
    public string Encode() =>
        Base64Url.EncodeToString(Encoding.UTF8.GetBytes(string.Create(
            CultureInfo.InvariantCulture,
            $"{(int)Sort}|{Severity}|{Impact:R}|{Since.UtcTicks}|{Id}")));

    /// <summary>Reads a token made by <see cref="Encode"/>.</summary>
    /// <param name="token">The token from the API client.</param>
    /// <param name="cursor">The cursor, when the token is valid.</param>
    /// <returns><see langword="true"/> when the token is one Veyra made.</returns>
    public static bool TryDecode(string token, out AdviceCursor? cursor)
    {
        cursor = null;

        if (string.IsNullOrEmpty(token) || token.Length > 1_000 || !Base64Url.IsValid(token))
        {
            return false;
        }

        string[] parts;

        try
        {
            parts = Encoding.UTF8.GetString(Base64Url.DecodeFromChars(token)).Split('|', 5);
        }
        catch (FormatException)
        {
            return false;
        }

        if (parts.Length != 5
            || !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var sort)
            || !Enum.IsDefined((AdviceSort)sort)
            || !int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var severity)
            || severity is < 1 or > 2
            || !double.TryParse(parts[2], NumberStyles.Float, CultureInfo.InvariantCulture, out var impact)
            || impact is < -1 or > 1
            || !long.TryParse(parts[3], NumberStyles.None, CultureInfo.InvariantCulture, out var ticks)
            || ticks > DateTimeOffset.MaxValue.UtcTicks
            || parts[4].Length is 0 or > 200)
        {
            return false;
        }

        cursor = new AdviceCursor(
            (AdviceSort)sort,
            severity,
            impact,
            new DateTimeOffset(ticks, TimeSpan.Zero),
            parts[4]);

        return true;
    }
}
