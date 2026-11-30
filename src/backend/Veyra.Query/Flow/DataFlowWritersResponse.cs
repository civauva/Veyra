namespace Veyra.Query.Flow;

/// <summary>The writers that drain the queues (ADR 0045).</summary>
/// <param name="Count">How many there are: one per signal.</param>
/// <param name="MaxBatch">The most records one stores at once.</param>
public sealed record DataFlowWritersResponse(
    int Count,
    int MaxBatch);
