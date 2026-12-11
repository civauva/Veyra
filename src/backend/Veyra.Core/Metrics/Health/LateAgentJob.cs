using Veyra.Core.Telemetry;

namespace Veyra.Core.Metrics.Health;

/// <summary>
/// A SQL Agent job that was 15 minutes or more past its schedule, without running, at some time in a period (VEY-123).
/// </summary>
/// <param name="Server">The server's block.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
/// <param name="Job">The job's name.</param>
public sealed record LateAgentJob(TelemetryBlock Server, string? Environment, string Job);
