using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Veyra.Core.Flow;

namespace Veyra.Alerting.Issues;

/// <summary>
/// Keeps the issues up to date while Veyra runs (VEY-98, ADR 0036): every 15 seconds the tracker adds the errors that
/// arrived since its bookmark, so an issue appears within about 15 seconds of its first error.
/// </summary>
/// <param name="services">
/// Resolves the tracker on every run. It needs the database, which may not be configured; resolving it inside the
/// guarded run turns that into a logged failure instead of a crash at startup.
/// </param>
/// <param name="clock">The clock behind the timer.</param>
/// <param name="logger">Receives failures, which are retried on the next run.</param>
/// <param name="work">Hears each run, for the Data flow screen (ADR 0045).</param>
internal sealed partial class IssueTracking(
    IServiceProvider services,
    TimeProvider clock,
    ILogger<IssueTracking> logger,
    IBackgroundWork? work = null) : BackgroundService
{
    /// <summary>How often new errors are added to the issues.</summary>
    public static readonly TimeSpan Interval = TimeSpan.FromSeconds(15);

    /// <summary>Tracks now and then on every tick until Veyra stops.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when Veyra stops.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval, clock);

        var failing = false;

        do
        {
            try
            {
                await services.GetRequiredService<IssueTracker>().RunAsync(stoppingToken);

                if (failing)
                {
                    LogRecovered();
                    failing = false;
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // Only the first failure in a row is a warning, so an outage does not fill the log every 15 seconds.
                if (failing)
                {
                    LogStillFailing(exception);
                }
                else
                {
                    LogFailed(exception);
                    failing = true;
                }
            }

            work?.Ran(new BackgroundRun("issue-tracking", "Issue tracking", Interval, clock.GetUtcNow(), !failing));
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Keeping the issues failed; retrying on the next run")]
    private partial void LogFailed(Exception exception);

    [LoggerMessage(Level = LogLevel.Debug, Message = "Keeping the issues is still failing")]
    private partial void LogStillFailing(Exception exception);

    [LoggerMessage(Level = LogLevel.Information, Message = "Keeping the issues works again")]
    private partial void LogRecovered();
}
