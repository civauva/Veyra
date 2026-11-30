namespace Veyra.Alerting.Digest;

/// <summary>What Veyra itself keeps and received, for a digest.</summary>
/// <param name="LogBytes">The disk the stored logs use.</param>
/// <param name="LogBudgetBytes">The most the logs may use; <see langword="null"/> without a limit.</param>
/// <param name="Logs">Log records received over the week.</param>
/// <param name="Spans">Spans received over the week.</param>
/// <param name="Points">Metric points received over the week.</param>
internal sealed record DigestUsage(long LogBytes, long? LogBudgetBytes, long Logs, long Spans, long Points);
