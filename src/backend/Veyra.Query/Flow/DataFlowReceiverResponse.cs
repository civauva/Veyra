namespace Veyra.Query.Flow;

/// <summary>The OTLP receiver (ADR 0045).</summary>
/// <param name="Endpoints">The ports Veyra listens on for OTLP, such as "HTTP 4318 · gRPC 4317", or null.</param>
/// <param name="KeysRefusedLastHour">Requests refused in the last hour for a missing or wrong ingestion key.</param>
/// <param name="ForbiddenLastHour">
/// Records refused in the last hour because their key may not send them, such as audit records from a browser key.
/// </param>
public sealed record DataFlowReceiverResponse(
    string? Endpoints,
    long KeysRefusedLastHour,
    long ForbiddenLastHour = 0);
