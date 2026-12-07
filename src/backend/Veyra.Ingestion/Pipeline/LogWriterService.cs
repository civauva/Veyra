using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Veyra.Core.LogRules;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Flow;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// Moves queued log records into storage in large batches, retrying while the database is unavailable.
/// </summary>
/// <remarks>
/// A failed batch is retried with growing pauses, up to 30 seconds, and never dropped. Meanwhile the queue fills and
/// senders are asked to retry, which is OTLP's normal way to ride out an outage.
/// </remarks>
/// <param name="queue">Where accepted records wait.</param>
/// <param name="writer">The storage module's writer.</param>
/// <param name="live">Hears each stored batch, for the live streams (ADR 0022).</param>
/// <param name="clock">The clock for retry pauses.</param>
/// <param name="logger">Receives write failures.</param>
/// <param name="flow">Counts each stored batch and how long it took (ADR 0045).</param>
/// <param name="rules">
/// The alert rules on log queries (ADR 0060 section 5), whose matching lines are counted with each batch.
/// </param>
internal sealed partial class LogWriterService(
    LogQueue queue,
    ILogWriter writer,
    ILiveTelemetry live,
    TimeProvider clock,
    ILogger<LogWriterService> logger,
    IngestionFlow? flow = null,
    ILogRuleMatchers? rules = null) : BackgroundService
{
    // Large enough for COPY to be efficient, small enough to keep a single transaction short.
    private const int _maxBatchRecords = 5_000;

    private static readonly TimeSpan _firstRetryDelay = TimeSpan.FromMilliseconds(500);

    private static readonly TimeSpan _maxRetryDelay = TimeSpan.FromSeconds(30);

    /// <summary>Writes batches until Veyra stops.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when Veyra stops.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            IReadOnlyList<LogRecord> first;

            try
            {
                first = await queue.ReadAsync(stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }

            var batch = new List<LogRecord>(first);

            // Gather whatever else is already waiting, so a busy moment becomes one COPY instead of many small ones.
            while (batch.Count < _maxBatchRecords && queue.TryRead(out var more))
            {
                batch.AddRange(more);
            }

            await WriteWithRetryAsync(batch, stoppingToken);
        }
    }

    private async Task WriteWithRetryAsync(List<LogRecord> batch, CancellationToken stoppingToken)
    {
        var delay = _firstRetryDelay;

        // Matched once, before the first attempt: every retry writes the same counts with the same lines.
        var ruleCounts = rules?.Current.Count(batch) ?? [];

        while (true)
        {
            try
            {
                var started = clock.GetTimestamp();
                await writer.WriteAsync(batch, ruleCounts, stoppingToken);
                queue.MarkWritten(batch.Count);
                flow?.Stored(IngestSignal.Logs, batch.Count, clock.GetElapsedTime(started));
                TellLive(batch);

                return;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                LogDroppedOnShutdown(batch.Count);

                return;
            }
            catch (Exception exception)
            {
                LogWriteFailed(exception, batch.Count, delay);
            }

            try
            {
                await Task.Delay(delay, clock, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                LogDroppedOnShutdown(batch.Count);

                return;
            }

            delay = TimeSpan.FromTicks(Math.Min(delay.Ticks * 2, _maxRetryDelay.Ticks));
        }
    }

    // Only once the batch is stored, so a retried batch is never shown twice. The live streams must not stop
    // ingestion: a failure there loses the batch for the streams only.
    private void TellLive(List<LogRecord> batch)
    {
        try
        {
            live.LogsWritten(batch);
        }
        catch (Exception exception)
        {
            LogLiveFailed(exception, batch.Count);
        }
    }

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Handing {Count} written log records to the live streams failed")]
    private partial void LogLiveFailed(Exception exception, int count);

    [LoggerMessage(
        Level = LogLevel.Error,
        Message = "Writing {Count} log records failed; retrying in {Delay}")]
    private partial void LogWriteFailed(Exception exception, int count, TimeSpan delay);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Veyra is stopping while {Count} log records are still unwritten; they are lost")]
    private partial void LogDroppedOnShutdown(int count);
}
