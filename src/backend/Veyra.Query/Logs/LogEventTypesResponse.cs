namespace Veyra.Query.Logs;

/// <summary>The Event types list of a range (ADR 0060, section 6).</summary>
/// <param name="Items">The types, in the order asked for.</param>
/// <param name="More">Whether more types had lines in the range than were listed.</param>
/// <param name="Since">
/// When types began to be kept; lines stored before have none. Null before any line had one.
/// </param>
/// <param name="BucketSeconds">The width of each trend bucket.</param>
/// <param name="BucketStarts">The start of each trend bucket.</param>
public sealed record LogEventTypesResponse(
    IReadOnlyList<LogEventTypeResponse> Items,
    bool More,
    DateTimeOffset? Since,
    int BucketSeconds,
    IReadOnlyList<DateTimeOffset> BucketStarts);
