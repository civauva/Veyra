using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Incidents;
using Veyra.Core.Flow;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Runs the <see cref="NotificationDispatcher"/> every <see cref="NotificationOptions.DispatchInterval"/> while Veyra
/// runs: first the incident sweep (ADR 0064), then the batches. A full batch is followed by the next one straight away,
/// so a backlog drains without waiting.
/// </summary>
/// <param name="services">
/// Resolves the dispatcher on every run. It needs the database, which may not be configured; resolving it inside the
/// guarded run turns that into a logged failure instead of a crash at startup.
/// </param>
/// <param name="options">The Alerting settings with the interval and the batch size.</param>
/// <param name="clock">The clock behind the timer.</param>
/// <param name="logger">Receives failures of the run itself, which are retried on the next tick.</param>
/// <param name="work">Hears each run, for the Data flow screen (ADR 0045).</param>
internal sealed partial class NotificationDispatch(
    IServiceProvider services,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    ILogger<NotificationDispatch> logger,
    IBackgroundWork? work = null) : BackgroundService
{
    /// <summary>Dispatches now and then on every tick until Veyra stops.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when Veyra stops.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(options.CurrentValue.Notifications.DispatchInterval, clock);

        var failing = false;

        do
        {
            DeliveryBacklog? waiting = null;
            IncidentSweepResult? swept = null;

            try
            {
                var dispatcher = services.GetRequiredService<NotificationDispatcher>();
                int tried;

                // Before sending, so the resolved messages and reminders it queues go out in this run (ADR 0064).
                swept = await dispatcher.SweepAsync(stoppingToken);

                do
                {
                    tried = await dispatcher.DispatchAsync(stoppingToken);
                }
                while (tried >= options.CurrentValue.Notifications.BatchSize);

                waiting = await services.GetRequiredService<DeliveryStore>().CountWaitingAsync(stoppingToken);

                if (failing)
                {
                    LogRecovered();
                    failing = false;
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // Only the first failure in a row is a warning, so a database outage does not fill the log.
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
                "notification-delivery",
                "Outbox delivery",
                options.CurrentValue.Notifications.DispatchInterval,
                clock.GetUtcNow(),
                !failing,
                waiting is { Retrying: > 0 } ? $"{waiting.Retrying} retrying"
                    : waiting is { Pending: > 0 } ? $"{waiting.Pending} waiting" : null,
                waiting is null
                    ? null
                    : new Dictionary<string, long>
                    {
                        ["pending"] = waiting.Pending,
                        ["retrying"] = waiting.Retrying,
                        ["incidentsResolved"] = swept?.Resolved ?? 0,
                        ["remindersQueued"] = swept?.Reminded ?? 0,
                    }));
        }
        while (await NextAsync(timer, stoppingToken));
    }

    // The interval is read again before every wait, so a change on the Settings screen applies from the next round
    // (ADR 0017).
    private ValueTask<bool> NextAsync(PeriodicTimer timer, CancellationToken stoppingToken)
    {
        timer.Period = options.CurrentValue.Notifications.DispatchInterval;

        return timer.WaitForNextTickAsync(stoppingToken);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Sending notifications failed; retrying on the next run")]
    private partial void LogFailed(Exception exception);

    [LoggerMessage(Level = LogLevel.Debug, Message = "Sending notifications is still failing")]
    private partial void LogStillFailing(Exception exception);

    [LoggerMessage(Level = LogLevel.Information, Message = "Sending notifications works again")]
    private partial void LogRecovered();
}
