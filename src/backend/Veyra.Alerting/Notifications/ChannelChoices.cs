using System.Globalization;
using Veyra.Alerting.Routing;
using Veyra.Core.Time;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Checks the areas and quiet hours entered for a channel, shared or personal (ADR 0065), and turns them into what is
/// stored. Pure, so every refusal is tested without a database.
/// </summary>
internal static class ChannelChoices
{
    /// <summary>The way quiet hours' times are written in requests and answers.</summary>
    public const string TimeFormat = "HH:mm";

    /// <summary>The areas a channel hears, from their names.</summary>
    /// <param name="names">The names entered; null or empty for all.</param>
    /// <returns>The areas, each once, in the order of the table; <see langword="null"/> for all.</returns>
    /// <exception cref="AlertingValidationException">A name is not an area.</exception>
    public static IReadOnlyList<AlertArea>? Areas(IReadOnlyList<string>? names)
    {
        if (names is not { Count: > 0 })
        {
            return null;
        }

        var areas = new HashSet<AlertArea>();

        foreach (var name in names)
        {
            if (!AlertAreas.TryParse(name?.Trim() ?? string.Empty, out var area))
            {
                throw new AlertingValidationException(
                    $"\"{name}\" is not an area. Choose from {string.Join(", ", AlertAreas.All)}.");
            }

            areas.Add(area);
        }

        return [.. AlertAreas.All.Where(areas.Contains)];
    }

    /// <summary>A channel's quiet hours, from what was entered.</summary>
    /// <param name="input">The quiet hours entered; <see langword="null"/> for none.</param>
    /// <param name="shared">
    /// Whether the channel is shared, and so names its zone; a person's own channel reads them in their account's.
    /// </param>
    /// <returns>The quiet hours, or <see langword="null"/> for none.</returns>
    /// <exception cref="AlertingValidationException">
    /// A time is not <c>HH:mm</c>, both times are alike, or the zone is unknown.
    /// </exception>
    public static QuietHours? Quiet(QuietHoursInput? input, bool shared)
    {
        if (input is null)
        {
            return null;
        }

        var from = Time(input.From, "begin");
        var until = Time(input.Until, "end");

        if (from == until)
        {
            throw new AlertingValidationException(
                "Quiet hours begin and end at different times; for no quiet hours, leave them out.");
        }

        if (!shared)
        {
            return new QuietHours(from, until, null, input.Weekends);
        }

        var zone = input.TimeZone?.Trim();

        if (string.IsNullOrEmpty(zone) || !TimeZones.TryFind(zone, out _))
        {
            throw new AlertingValidationException(
                $"\"{input.TimeZone}\" is not a time zone Veyra knows. Use an IANA name, such as Europe/Berlin.");
        }

        return new QuietHours(from, until, zone, input.Weekends);
    }

    /// <summary>Writes a time of quiet hours as requests take it.</summary>
    /// <param name="time">The time.</param>
    /// <returns>The time as <c>HH:mm</c>.</returns>
    public static string Format(TimeOnly time) => time.ToString(TimeFormat, CultureInfo.InvariantCulture);

    private static TimeOnly Time(string? text, string which) =>
        TimeOnly.TryParseExact(
            text?.Trim(),
            TimeFormat,
            CultureInfo.InvariantCulture,
            DateTimeStyles.None,
            out var time)
            ? time
            : throw new AlertingValidationException(
                $"\"{text}\" is not a time for quiet hours to {which}. Write it as HH:mm, such as 22:00.");
}
