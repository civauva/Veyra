using Veyra.Core.LogKeeping;

namespace Veyra.Core.Flow;

/// <summary>The ingestion's figures at one moment (ADR 0045).</summary>
/// <param name="At">When they were taken.</param>
/// <param name="Since">When counting began: Veyra's start.</param>
/// <param name="Senders">The senders seen in the last 10 minutes, most records first.</param>
/// <param name="Queues">One queue per signal: logs, spans, and points.</param>
/// <param name="KeysRefusedLastHour">Requests refused in the last hour for a missing or wrong ingestion key.</param>
/// <param name="Writers">How many writers drain the queues.</param>
/// <param name="MaxBatch">The most records a writer stores at once.</param>
public sealed record IngestionFlowSnapshot(
    DateTimeOffset At,
    DateTimeOffset Since,
    IReadOnlyList<SenderFlow> Senders,
    IReadOnlyList<QueueFlow> Queues,
    long KeysRefusedLastHour,
    int Writers,
    int MaxBatch)
{
    /// <summary>
    /// The log lines each drop rule, or a key's minimum level, dropped from each key in the last hour (ADR 0060 section
    /// 7), most first.
    /// </summary>
    public IReadOnlyList<LogRuleDrops> RuleDrops { get; init; } = [];

    /// <summary>
    /// Records refused in the last hour because their key may not send them: audit or agent records from a browser
    /// key, or a probe's answer from a key that is no agent's.
    /// </summary>
    public long ForbiddenLastHour { get; init; }
}
