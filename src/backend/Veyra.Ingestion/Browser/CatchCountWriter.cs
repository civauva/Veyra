using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// Writes what the catch rules caught every 10 seconds (ADR 0086), so a rule ends soon after it caught enough. Counts
/// that cannot be written are kept for the next try; a restart loses at most 10 seconds of them.
/// </summary>
/// <param name="counter">Counts the caught traces as they arrive.</param>
/// <param name="rules">The rules, which the counts are added to.</param>
/// <param name="clock">The clock the waits are timed by.</param>
/// <param name="logger">Logs a failed write.</param>
internal sealed partial class CatchCountWriter(
    ClickCounter counter,
    CatchRuleStore rules,
    TimeProvider clock,
    ILogger<CatchCountWriter> logger) : BackgroundService
{
    /// <summary>How often the counts are written.</summary>
    public static readonly TimeSpan Interval = TimeSpan.FromSeconds(10);

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval, clock);

        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                await WriteAsync(stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Stopping: the counts of the last seconds are lost, as the ADR says.
        }
    }

    /// <summary>Writes the counts taken since the last write.</summary>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when they are written or kept for the next try.</returns>
    internal async Task WriteAsync(CancellationToken cancellationToken)
    {
        var caught = counter.TakeCaught();

        if (caught.Count == 0)
        {
            return;
        }

        try
        {
            await rules.AddCaughtAsync(caught, cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            counter.GiveBack(caught);
            LogWriteFailed(exception, caught.Count);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Could not write what {Rules} catch rules caught; trying again.")]
    private partial void LogWriteFailed(Exception exception, int rules);
}
