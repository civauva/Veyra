using System.Collections.Concurrent;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Core.Flow;
using Veyra.Uptime.Probes;
using Veyra.Uptime.Store;

namespace Veyra.Uptime.Runner;

/// <summary>
/// Runs the network checks that are due, at most <see cref="UptimeOptions.MaxParallel"/> at once, and deletes old
/// results and outages once an hour (ADR 0049).
/// </summary>
/// <param name="services">
/// Resolves the store on every tick. It needs the database, which may not be configured; resolving it inside the
/// guarded tick turns that into a logged failure instead of a crash at startup.
/// </param>
/// <param name="probe">Runs one check.</param>
/// <param name="options">The Uptime settings.</param>
/// <param name="clock">The clock behind the ticks and the runs' times.</param>
/// <param name="logger">Receives failures, which are retried on the next tick.</param>
/// <param name="work">Hears each tick, for the Data flow screen (ADR 0045).</param>
internal sealed partial class UptimeRunner(
    IServiceProvider services,
    NetworkProbe probe,
    IOptionsMonitor<UptimeOptions> options,
    TimeProvider clock,
    ILogger<UptimeRunner> logger,
    IBackgroundWork? work = null) : BackgroundService
{
    /// <summary>How often the runner looks for due checks; a check runs at most this late.</summary>
    public static readonly TimeSpan Tick = TimeSpan.FromSeconds(5);

    private static readonly TimeSpan _cleanUpEvery = TimeSpan.FromHours(1);

    private readonly ConcurrentDictionary<Guid, Task> _running = new();

    private DateTimeOffset _cleanedAt = DateTimeOffset.MinValue;

    /// <summary>Looks for due checks now and then on every tick until Veyra stops, then waits for the runs.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when Veyra stops.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Tick, clock);
        var failing = false;

        try
        {
            do
            {
                var started = 0;

                try
                {
                    started = await StartDueAsync(stoppingToken);

                    if (failing)
                    {
                        LogRecovered();
                        failing = false;
                    }
                }
                catch (Exception exception) when (exception is not OperationCanceledException)
                {
                    // A database outage must not stop the checks for good. Only the first failure in a row is a
                    // warning, so an outage does not fill the log every few seconds.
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
                    "uptime-checks",
                    "Uptime checks",
                    Tick,
                    clock.GetUtcNow(),
                    !failing,
                    Counts: new Dictionary<string, long> { ["started"] = started, ["running"] = _running.Count }));
            }
            while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }

        await Task.WhenAll(_running.Values);
    }

    private async Task<int> StartDueAsync(CancellationToken stoppingToken)
    {
        var store = services.GetRequiredService<CheckStore>();
        var now = clock.GetUtcNow();
        var free = options.CurrentValue.MaxParallel - _running.Count;

        if (now - _cleanedAt >= _cleanUpEvery)
        {
            var current = options.CurrentValue;
            await store.CleanUpAsync(
                now.AddDays(-current.ResultDays),
                now.AddDays(-current.OutageDays),
                stoppingToken);
            _cleanedAt = now;
        }

        if (free <= 0)
        {
            return 0;
        }

        // Ask for more than fit, since a check still running from the last tick is due again and is passed over.
        var due = await store.ListDueAsync(now, free + _running.Count, stoppingToken);
        var started = 0;

        foreach (var check in due)
        {
            if (started == free || _running.ContainsKey(check.Id))
            {
                continue;
            }

            // The run waits until it is listed, so even one that ends at once takes itself off the list after.
            var listed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            _running[check.Id] = RunAsync(store, check, now, listed.Task, stoppingToken);
            listed.SetResult();
            started++;
        }

        return started;
    }

    private async Task RunAsync(
        CheckStore store,
        CheckRow check,
        DateTimeOffset at,
        Task listed,
        CancellationToken stoppingToken)
    {
        // Waiting also lets the tick that started it carry on, so one slow target never holds up the others.
        await listed;

        try
        {
            var outcome = await probe.RunAsync(check.Settings, at, stoppingToken);
            await store.RecordAsync(check.Id, outcome, stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
        catch (Exception exception)
        {
            LogRunFailed(exception, check.Settings.Name);
        }
        finally
        {
            _running.TryRemove(check.Id, out _);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Uptime checks could not run; retrying every few seconds")]
    private partial void LogFailed(Exception exception);

    [LoggerMessage(Level = LogLevel.Debug, Message = "Uptime checks still cannot run")]
    private partial void LogStillFailing(Exception exception);

    [LoggerMessage(Level = LogLevel.Information, Message = "Uptime checks run again")]
    private partial void LogRecovered();

    [LoggerMessage(Level = LogLevel.Warning, Message = "The uptime check {Check} could not be stored")]
    private partial void LogRunFailed(Exception exception, string check);
}
