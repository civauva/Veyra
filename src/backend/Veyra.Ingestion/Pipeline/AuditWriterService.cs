using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Veyra.Core.Audit;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// Chains queued audit records into the audit trail as soon as they arrive (VEY-100, ADR 0041), retrying while the
/// database is unavailable.
/// </summary>
/// <remarks>
/// Unlike the log writer it does not wait to gather a large batch, so a record spends as little time as possible in
/// memory. When Veyra stops, it writes what is still queued before it ends, for up to <see cref="DrainTime"/>; only a
/// crash between accepting and chaining loses records, as for every signal.
/// </remarks>
/// <param name="queue">Where accepted audit records wait.</param>
/// <param name="writer">The Storage module's audit trail.</param>
/// <param name="clock">The clock for retry pauses.</param>
/// <param name="logger">Receives write failures.</param>
internal sealed partial class AuditWriterService(
    AuditQueue queue,
    IAuditWriter writer,
    TimeProvider clock,
    ILogger<AuditWriterService> logger) : BackgroundService
{
    /// <summary>How long stopping Veyra waits for the queued audit records to be chained.</summary>
    public static readonly TimeSpan DrainTime = TimeSpan.FromSeconds(10);

    private const int _maxBatchRecords = 1_000;

    private static readonly TimeSpan _firstRetryDelay = TimeSpan.FromMilliseconds(500);

    private static readonly TimeSpan _maxRetryDelay = TimeSpan.FromSeconds(30);

    /// <summary>Chains batches until Veyra stops, then what is left.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when the queue is written or the drain time is over.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        List<AuditRecord>? pending = null;

        while (!stoppingToken.IsCancellationRequested)
        {
            IReadOnlyList<AuditRecord> first;

            try
            {
                first = await queue.ReadAsync(stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }

            var batch = Gather(first);

            if (!await WriteWithRetryAsync(batch, stoppingToken))
            {
                // Stopping while the database was away: the batch is written first in the drain below.
                pending = batch;
            }
        }

        using var drain = new CancellationTokenSource(DrainTime, clock);

        if (pending is not null && !await WriteWithRetryAsync(pending, drain.Token))
        {
            LogLostOnShutdown(pending.Count + queue.QueuedRecords);

            return;
        }

        while (queue.TryRead(out var left))
        {
            var batch = Gather(left);

            if (!await WriteWithRetryAsync(batch, drain.Token))
            {
                LogLostOnShutdown(batch.Count + queue.QueuedRecords);

                return;
            }
        }
    }

    private List<AuditRecord> Gather(IReadOnlyList<AuditRecord> first)
    {
        var batch = new List<AuditRecord>(first);

        while (batch.Count < _maxBatchRecords && queue.TryRead(out var more))
        {
            batch.AddRange(more);
        }

        return batch;
    }

    // True once the batch is chained; false when the token ended the retries first.
    private async Task<bool> WriteWithRetryAsync(List<AuditRecord> batch, CancellationToken cancellationToken)
    {
        var delay = _firstRetryDelay;

        while (true)
        {
            try
            {
                await writer.WriteAsync(batch, CancellationToken.None);
                queue.MarkWritten(batch.Count);

                return true;
            }
            catch (Exception exception)
            {
                LogWriteFailed(exception, batch.Count, delay);
            }

            try
            {
                await Task.Delay(delay, clock, cancellationToken);
            }
            catch (OperationCanceledException)
            {
                return false;
            }

            delay = TimeSpan.FromTicks(Math.Min(delay.Ticks * 2, _maxRetryDelay.Ticks));
        }
    }

    [LoggerMessage(
        Level = LogLevel.Error,
        Message = "Chaining {Count} audit records failed; retrying in {Delay}")]
    private partial void LogWriteFailed(Exception exception, int count, TimeSpan delay);

    [LoggerMessage(
        Level = LogLevel.Critical,
        Message = "Veyra stopped before {Count} audit records could be chained; they are lost")]
    private partial void LogLostOnShutdown(int count);
}
