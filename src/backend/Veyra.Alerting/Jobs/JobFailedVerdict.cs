using Veyra.Core.Alerts;

namespace Veyra.Alerting.Jobs;

/// <summary>What the failed-job rule decided for one job (ADR 0059).</summary>
/// <param name="Severity">A caution while the job's alert should be open; <see langword="null"/> to close it.</param>
/// <param name="Value">
/// 1 when the newest finished run failed, 0 when it succeeded; <see langword="null"/> when the job no longer runs, so its
/// alert closes with the last measurement it had.
/// </param>
internal sealed record JobFailedVerdict(AlertSeverity? Severity, double? Value);
