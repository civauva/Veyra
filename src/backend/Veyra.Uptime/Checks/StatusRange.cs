using System.Globalization;

namespace Veyra.Uptime.Checks;

/// <summary>The HTTP statuses an HTTP check counts as up, such as <c>200-399</c> or <c>204</c>.</summary>
/// <param name="Low">The lowest status that counts.</param>
/// <param name="High">The highest status that counts.</param>
internal readonly record struct StatusRange(int Low, int High)
{
    /// <summary>The range a check takes when none is given: any success or redirect.</summary>
    public const string Default = "200-399";

    /// <summary>Whether a status counts as up.</summary>
    /// <param name="status">The status the server answered.</param>
    /// <returns>Whether it is within the range.</returns>
    public bool Contains(int status) => status >= Low && status <= High;

    /// <summary>Reads a range written as one status or as two joined by a dash.</summary>
    /// <param name="text">The text, such as <c>200-399</c>.</param>
    /// <param name="range">The range, when the text is one.</param>
    /// <returns>Whether the text is a range of statuses between 100 and 599, lowest first.</returns>
    public static bool TryParse(string? text, out StatusRange range)
    {
        range = default;

        if (string.IsNullOrWhiteSpace(text))
        {
            return false;
        }

        var parts = text.Trim().Split('-');

        if (parts.Length > 2 || !TryStatus(parts[0], out var low))
        {
            return false;
        }

        var high = low;

        if (parts.Length == 2 && !TryStatus(parts[1], out high))
        {
            return false;
        }

        if (high < low)
        {
            return false;
        }

        range = new StatusRange(low, high);

        return true;
    }

    /// <summary>Writes the range as <see cref="TryParse"/> reads it.</summary>
    /// <returns>The status, or the two joined by a dash.</returns>
    public override string ToString() =>
        Low == High
            ? Low.ToString(CultureInfo.InvariantCulture)
            : string.Create(CultureInfo.InvariantCulture, $"{Low}-{High}");

    private static bool TryStatus(string text, out int status) =>
        int.TryParse(text.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out status)
        && status is >= 100 and <= 599;
}
