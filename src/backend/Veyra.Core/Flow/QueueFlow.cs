using Veyra.Core.Telemetry;

namespace Veyra.Core.Flow;

/// <summary>One ingestion queue and its writer, at one moment.</summary>
/// <param name="Signal">What it holds.</param>
/// <param name="Queued">Records accepted but not yet stored.</param>
/// <param name="Capacity">Its limit, from Settings → Ingestion.</param>
/// <param name="InPerSecond">Records accepted per second over the last 10 seconds.</param>
/// <param name="OutPerSecond">Records stored per second over the last 10 seconds.</param>
/// <param name="RefusedLastMinute">Requests refused in the last minute because it was full.</param>
/// <param name="DroppedLastMinute">Records refused in the last minute because it was full.</param>
/// <param name="DroppedLastHour">Records refused in the last hour because it was full.</param>
/// <param name="BatchesLastMinute">Batches stored in the last minute.</param>
/// <param name="StoredLastMinute">Records stored in the last minute.</param>
/// <param name="WriteSeconds">The average time to store a batch over the last minute, or null without writes.</param>
public sealed record QueueFlow(
    IngestSignal Signal,
    int Queued,
    int Capacity,
    double InPerSecond,
    double OutPerSecond,
    long RefusedLastMinute,
    long DroppedLastMinute,
    long DroppedLastHour,
    long BatchesLastMinute,
    long StoredLastMinute,
    double? WriteSeconds)
{
    /// <summary>
    /// Log lines a drop rule or a key's minimum level dropped before the queue in the last hour (ADR 0060 section 7);
    /// zero for spans and points.
    /// </summary>
    public long RuleDroppedLastHour { get; init; }
}
