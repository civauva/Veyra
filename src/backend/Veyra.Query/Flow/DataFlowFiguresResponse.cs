namespace Veyra.Query.Flow;

/// <summary>The Data flow screen's five figures (ADR 0045).</summary>
/// <param name="ReceivedPerSecond">Records accepted into the queues per second, over 10 seconds.</param>
/// <param name="Senders">Distinct senders in the last 10 minutes.</param>
/// <param name="StoredPerSecond">Records stored per second, over 10 seconds.</param>
/// <param name="AverageBatch">The writers' average batch over the last minute, or null without writes.</param>
/// <param name="RefusedPerMinute">Requests refused in the last minute because a queue was full.</param>
/// <param name="RefusedReason">Why, such as "traces queue is full", or null.</param>
/// <param name="LostLastHour">
/// Records refused in the last hour for a full queue: lost unless the sender retried.
/// </param>
/// <param name="LostSignal">The signal that lost the most, or null.</param>
/// <param name="LagSeconds">Seconds from received to searchable, estimated; null without writes.</param>
public sealed record DataFlowFiguresResponse(
    double ReceivedPerSecond,
    int Senders,
    double StoredPerSecond,
    double? AverageBatch,
    long RefusedPerMinute,
    string? RefusedReason,
    long LostLastHour,
    string? LostSignal,
    double? LagSeconds);
