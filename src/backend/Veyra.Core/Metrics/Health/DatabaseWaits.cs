using Veyra.Core.Telemetry;

namespace Veyra.Core.Metrics.Health;

/// <summary>What one database server waited on most over a period, for the weekly digest (VEY-123).</summary>
/// <param name="Server">The server's block.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
/// <param name="Seconds">The seconds its sessions waited in the period, idle background waits left out.</param>
/// <param name="Top">The wait types waited on most, the most first.</param>
public sealed record DatabaseWaits(
    TelemetryBlock Server,
    string? Environment,
    double Seconds,
    IReadOnlyList<WaitTotal> Top);
