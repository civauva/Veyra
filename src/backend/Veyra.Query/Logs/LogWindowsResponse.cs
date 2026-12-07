namespace Veyra.Query.Logs;

/// <summary>
/// The preview of an alert rule on a log query (ADR 0060 section 5): the last 24 hours, window by window, and how
/// often the rule would have alerted.
/// </summary>
/// <param name="WindowSeconds">The length of each window, the rule's.</param>
/// <param name="From">The start of the first window.</param>
/// <param name="To">The end of the last window: the end of the current minute.</param>
/// <param name="Windows">Every window, oldest first.</param>
/// <param name="Lines">The lines the query matched over the 24 hours.</param>
/// <param name="Passing">How many windows passed the count.</param>
/// <param name="Firings">How many times the rule would have alerted: each run of passing windows once.</param>
public sealed record LogWindowsResponse(
    int WindowSeconds,
    DateTimeOffset From,
    DateTimeOffset To,
    IReadOnlyList<LogWindowResponse> Windows,
    long Lines,
    int Passing,
    int Firings);
