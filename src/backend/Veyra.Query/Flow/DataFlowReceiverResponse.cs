namespace Veyra.Query.Flow;

/// <summary>The OTLP receiver (ADR 0045).</summary>
/// <param name="Endpoints">The ports Veyra listens on for OTLP, such as "HTTP 4318 · gRPC 4317", or null.</param>
/// <param name="KeysRefusedLastHour">Requests refused in the last hour for a missing or wrong ingestion key.</param>
public sealed record DataFlowReceiverResponse(
    string? Endpoints,
    long KeysRefusedLastHour);
