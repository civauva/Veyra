namespace Veyra.Core.LogQueries;

/// <summary>One event type and its lines in a range (ADR 0060, section 6).</summary>
/// <param name="Type">The type: the hash of its template.</param>
/// <param name="Template">The template's text.</param>
/// <param name="FirstSeen">When a line of the type was first stored.</param>
/// <param name="LastSeen">When a line of the type was last stored.</param>
/// <param name="Records">Its lines in the range.</param>
/// <param name="Buckets">Its lines per trend bucket, in the order of the list's bucket starts.</param>
public sealed record LogEventTypeCount(
    long Type,
    string Template,
    DateTimeOffset FirstSeen,
    DateTimeOffset LastSeen,
    long Records,
    IReadOnlyList<long> Buckets);
