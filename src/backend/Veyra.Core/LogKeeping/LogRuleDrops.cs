namespace Veyra.Core.LogKeeping;

/// <summary>
/// The log lines one drop rule, or a key's minimum level, dropped from one sender's key in the last hour (ADR 0045,
/// ADR 0060 section 7), so nothing is lost without a trace.
/// </summary>
/// <param name="Rule">The drop rule; null for lines below the key's minimum level.</param>
/// <param name="Key">The ingestion key the lines came with; null for a request without one.</param>
/// <param name="LastHour">How many lines it dropped in the last hour.</param>
public sealed record LogRuleDrops(Guid? Rule, Guid? Key, long LastHour);
