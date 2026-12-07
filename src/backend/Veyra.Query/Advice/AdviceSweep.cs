using System.Globalization;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Veyra.Core.Flow;

namespace Veyra.Query.Advice;

/// <summary>
/// Keeps the SQL Servers' findings and tuning advice listable while Veyra runs (VEY-208, ADR 0067): every 15 minutes
/// one run of <see cref="AdviceSweepRun"/> reads up to 20 servers, the ones read longest ago first. The pages keep
/// working out their findings themselves; the sweep only stores them for the Advice list.
/// </summary>
/// <param name="services">
/// Resolves the run on every tick. It needs the database, and the Alerting module to store what it finds; resolving
/// it inside the guarded run turns a missing one into a logged failure instead of a crash at startup.
/// </param>
/// <param name="clock">The clock behind the timer.</param>
/// <param name="logger">Receives failures, which are retried on the next run.</param>
/// <param name="work">Hears each run, for the Data flow screen (ADR 0045).</param>
internal sealed partial class AdviceSweep(
    IServiceProvider services,
    TimeProvider clock,
    ILogger<AdviceSweep> logger,
    IBackgroundWork? work = null) : BackgroundService
{
    /// <summary>How often the sweep runs.</summary>
    public static readonly TimeSpan Interval = TimeSpan.FromMinutes(15);

    /// <summary>Sweeps now and then on every tick until Veyra stops.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when Veyra stops.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval, clock);

        var failing = false;

        do
        {
            AdviceSweepResult? result = null;

            try
            {
                result = await services.GetRequiredService<AdviceSweepRun>().RunAsync(stoppingToken);

                if (failing)
                {
                    LogRecovered();
                    failing = false;
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // Only the first failure in a row is a warning, so an outage does not fill the log every run.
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

            work?.Ran(new BackgroundRun(
                "advice-sweep",
                "Advice sweep",
                Interval,
                clock.GetUtcNow(),
                !failing,
                result is null ? null : Detail(result),
                result is null
                    ? null
                    : new Dictionary<string, long>
                    {
                        ["servers"] = result.Servers,
                        ["failed"] = result.Failed,
                        ["findings"] = result.Findings,
                    }));
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    // What a run says in a few words: the servers it read, and those that failed.
    private static string Detail(AdviceSweepResult result) =>
        string.Create(
            CultureInfo.InvariantCulture,
            $"{result.Servers} {(result.Servers == 1 ? "server" : "servers")} read")
        + (result.Failed > 0 ? string.Create(CultureInfo.InvariantCulture, $", {result.Failed} failed") : "");

    [LoggerMessage(Level = LogLevel.Warning, Message = "The advice sweep failed; retrying on the next run")]
    private partial void LogFailed(Exception exception);

    [LoggerMessage(Level = LogLevel.Debug, Message = "The advice sweep is still failing")]
    private partial void LogStillFailing(Exception exception);

    [LoggerMessage(Level = LogLevel.Information, Message = "The advice sweep works again")]
    private partial void LogRecovered();
}
