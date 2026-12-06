namespace Veyra.Query.Routes;

/// <summary>
/// The durations a route's reads accept, in milliseconds (ADR 0058): a band picked on the dots or a heat map cell. A
/// request's duration is a number from zero to a day; anything else, as infinity or a number too large for a
/// <see cref="TimeSpan"/>, is refused with a 400 rather than failing the read.
/// </summary>
internal static class RouteDurations
{
    /// <summary>The longest duration accepted: a day, far beyond any request a route answers.</summary>
    public const double MaxMs = 86_400_000;

    /// <summary>The words a refusal gives.</summary>
    public const string Refusal = "Durations are milliseconds from 0 to 86400000, a day.";

    /// <summary>Whether a duration given, if any, is a number from zero to a day.</summary>
    /// <param name="milliseconds">The duration, or null when none was given.</param>
    /// <returns>True when it is missing or within bounds.</returns>
    public static bool IsValid(double? milliseconds) =>
        milliseconds is not { } value || (double.IsFinite(value) && value is >= 0 and <= MaxMs);
}
