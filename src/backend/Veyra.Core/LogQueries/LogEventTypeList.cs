namespace Veyra.Core.LogQueries;

/// <summary>The event types of a range (ADR 0060, section 6).</summary>
/// <param name="Items">The types, in the order asked for.</param>
/// <param name="More">Whether more types had lines in the range than were listed.</param>
/// <param name="Since">When types began to be kept, at the upgrade; null before any line had one.</param>
/// <param name="BucketStarts">The start of each trend bucket.</param>
public sealed record LogEventTypeList(
    IReadOnlyList<LogEventTypeCount> Items,
    bool More,
    DateTimeOffset? Since,
    IReadOnlyList<DateTimeOffset> BucketStarts);
