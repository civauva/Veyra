using System.Globalization;
using System.Text;

namespace Veyra.Mcp.Api;

/// <summary>The place in the list of calls where the next page starts: the last call's time and ID.</summary>
internal static class AgentCallCursor
{
    /// <summary>Writes a cursor.</summary>
    /// <param name="at">The last call's time.</param>
    /// <param name="id">The last call's ID.</param>
    /// <returns>The cursor.</returns>
    public static string Write(DateTimeOffset at, Guid id) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes($"{at.UtcTicks.ToString(CultureInfo.InvariantCulture)}:{id:N}"))
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

    /// <summary>Reads a cursor.</summary>
    /// <param name="cursor">The cursor.</param>
    /// <returns>The time and ID, or null when it is not one Veyra wrote.</returns>
    public static (DateTimeOffset At, Guid Id)? Read(string cursor)
    {
        try
        {
            var text = cursor.Replace('-', '+').Replace('_', '/');
            text = text.PadRight(text.Length + ((4 - (text.Length % 4)) % 4), '=');
            var parts = Encoding.UTF8.GetString(Convert.FromBase64String(text)).Split(':');

            return parts.Length == 2
                && long.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var ticks)
                && ticks <= DateTimeOffset.MaxValue.UtcTicks
                && Guid.TryParseExact(parts[1], "N", out var id)
                    ? (new DateTimeOffset(ticks, TimeSpan.Zero), id)
                    : null;
        }
        catch (FormatException)
        {
            return null;
        }
    }
}
