namespace Veyra.Query.Logs;

/// <summary>One event type of a range, as the Event types list shows it (ADR 0060, section 6).</summary>
/// <param name="Type">The type, as 16 hexadecimal digits; <c>type:</c> followed by it finds its lines.</param>
/// <param name="Template">The template, or null when the person's teams hide log messages.</param>
/// <param name="FirstSeen">When a line of the type was first stored.</param>
/// <param name="LastSeen">When a line of the type was last stored.</param>
/// <param name="New">Whether it was first seen within the range.</param>
/// <param name="Records">Its lines in the range.</param>
/// <param name="Buckets">Its lines per trend bucket.</param>
public sealed record LogEventTypeResponse(
    string Type,
    string? Template,
    DateTimeOffset FirstSeen,
    DateTimeOffset LastSeen,
    bool New,
    long Records,
    IReadOnlyList<long> Buckets);
