namespace Veyra.Query.Flow;

/// <summary>One signal's store (ADR 0045).</summary>
/// <param name="Signal">logs, metrics, or traces.</param>
/// <param name="Label">Such as "Logs".</param>
/// <param name="UsedBytes">Its size, or null when unknown.</param>
/// <param name="RetentionDays">How long it is kept.</param>
/// <param name="Detail">A few words on how it is kept.</param>
public sealed record DataFlowStoreResponse(
    string Signal,
    string Label,
    long? UsedBytes,
    int RetentionDays,
    string Detail);
