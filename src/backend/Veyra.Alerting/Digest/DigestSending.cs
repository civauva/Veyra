using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Veyra.Core.Flow;

namespace Veyra.Alerting.Digest;

/// <summary>
/// Runs a <see cref="DigestRun"/> every minute while Veyra runs (ADR 0037). A minute is soon enough for a digest
/// due on the hour, and for its retries, which wait at least 30 seconds.
/// </summary>
/// <param name="services">
/// Resolves the run every round. It needs the database, which may not be configured; resolving it inside the guarded
/// round turns that into a logged failure instead of a crash at startup.
/// </param>
/// <param name="clock">The clock behind the timer.</param>
/// <param name="logger">Logs failed rounds.</param>
/// <param name="work">Hears each run, for the Data flow screen (ADR 0045).</param>
internal sealed partial class DigestSending(
    IServiceProvider services,
    TimeProvider clock,
    ILogger<DigestSending> logger,
    IBackgroundWork? work = null) : BackgroundService
{
    /// <summary>How often a round runs.</summary>
    public static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval, clock);
        var failing = false;

        do
        {
            try
            {
                await services.GetRequiredService<DigestRun>().RunAsync(stoppingToken);
                failing = false;
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // Only the first failure in a row is a warning, so a database outage does not fill the log.
                if (!failing)
                {
                    LogFailed(exception);
                    failing = true;
                }
            }

            work?.Ran(new BackgroundRun("digest", "Weekly digest", Interval, clock.GetUtcNow(), !failing));
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "The weekly digest round failed; retrying on the next one")]
    private partial void LogFailed(Exception exception);
}
