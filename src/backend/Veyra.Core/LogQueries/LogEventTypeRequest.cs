using Veyra.Core.Telemetry;

namespace Veyra.Core.LogQueries;

/// <summary>What the Event types list reads (ADR 0060, section 6).</summary>
/// <param name="Query">The range and its filters: service, environment, and level.</param>
/// <param name="BucketSize">The width of each type's trend buckets, a whole number of hours.</param>
/// <param name="Newest">First seen newest first; otherwise the most lines first.</param>
/// <param name="Limit">How many types at most.</param>
public sealed record LogEventTypeRequest(LogQuery Query, TimeSpan BucketSize, bool Newest, int Limit);
