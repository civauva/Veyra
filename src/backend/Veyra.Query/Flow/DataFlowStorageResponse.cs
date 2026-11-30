namespace Veyra.Query.Flow;

/// <summary>PostgreSQL on the Data flow screen (ADR 0045).</summary>
/// <param name="Database">The database's name, or null.</param>
/// <param name="UsedBytes">The whole database's size, or null when it cannot be read.</param>
/// <param name="Stores">Logs, metrics, and traces.</param>
public sealed record DataFlowStorageResponse(
    string? Database,
    long? UsedBytes,
    IReadOnlyList<DataFlowStoreResponse> Stores);
