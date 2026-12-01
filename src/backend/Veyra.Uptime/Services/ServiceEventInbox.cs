using System.Threading.Channels;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Veyra.Core.Uptime;
using Veyra.Uptime.Checks;
using Veyra.Uptime.Store;

namespace Veyra.Uptime.Services;

/// <summary>
/// Takes the Service Control Manager events the ingestion hands over, in a bounded queue, and applies them to the
/// Windows service checks of their hosts (ADR 0049).
/// </summary>
/// <param name="services">Resolves the store for each batch, as the runner does.</param>
/// <param name="logger">Receives failures; the events of a failed batch are lost, and the next event of each service
/// sets its state again.</param>
internal sealed partial class ServiceEventInbox(IServiceProvider services, ILogger<ServiceEventInbox> logger)
    : BackgroundService, IServiceEventReports
{
    /// <summary>How many events wait at most; more are refused, and the agent sends them again.</summary>
    public const int Capacity = 10_000;

    private readonly Channel<ServiceEventReport> _queue = Channel.CreateBounded<ServiceEventReport>(
        new BoundedChannelOptions(Capacity) { SingleReader = true, FullMode = BoundedChannelFullMode.Wait });

    /// <inheritdoc />
    public bool TryAccept(IReadOnlyList<ServiceEventReport> reports)
    {
        ArgumentNullException.ThrowIfNull(reports);

        // Events the queue took before it filled up come again with the retry, and are kept only once.
        return reports.All(_queue.Writer.TryWrite);
    }

    /// <summary>Applies the queued events until Veyra stops.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when Veyra stops.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (await _queue.Reader.WaitToReadAsync(stoppingToken))
            {
                var batch = new List<ServiceEventReport>();

                while (batch.Count < 1_000 && _queue.Reader.TryRead(out var report))
                {
                    batch.Add(report);
                }

                try
                {
                    await ApplyAsync(services.GetRequiredService<CheckStore>(), batch, stoppingToken);
                }
                catch (Exception exception) when (exception is not OperationCanceledException)
                {
                    LogFailed(exception, batch.Count);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
    }

    /// <summary>Applies events to the checks of their services, oldest first.</summary>
    /// <param name="store">The checks.</param>
    /// <param name="reports">The events, as the agents sent them.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>How many events changed a check's history.</returns>
    internal static async Task<int> ApplyAsync(
        CheckStore store,
        IReadOnlyList<ServiceEventReport> reports,
        CancellationToken cancellationToken)
    {
        var applied = 0;
        var events = reports
            .Select(report => ServiceEventReader.TryRead(report, out var read) ? read : null)
            .OfType<ServiceEvent>()
            .OrderBy(read => read.At)
            .GroupBy(read => read.Host);

        foreach (var host in events)
        {
            var checks = await store.ListServiceChecksAsync(host.Key, cancellationToken);

            foreach (var read in host)
            {
                foreach (var check in checks.Where(check => read.Matches(check.Settings.Service ?? "")))
                {
                    var outcome = new RunOutcome(read.Change == ServiceChange.Running, read.At, null, read.Words, null);

                    if (await store.RecordAsync(check.Id, outcome, cancellationToken) is not null)
                    {
                        applied++;
                    }
                }
            }
        }

        return applied;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Count} Windows service events could not be applied")]
    private partial void LogFailed(Exception exception, int count);
}
