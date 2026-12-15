using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Veyra.Mcp.Calls;

/// <summary>Once an hour, forgets what agents got after 7 days and their calls after 90 (ADR 0084).</summary>
/// <param name="services">
/// Where the store is found when the cleanup runs, not when Veyra starts, so Veyra starts without storage, as its
/// health checks do.
/// </param>
/// <param name="clock">The time.</param>
/// <param name="logger">Where failures are logged.</param>
internal sealed partial class AgentCallCleanup(
    IServiceProvider services,
    TimeProvider clock,
    ILogger<AgentCallCleanup> logger)
    : BackgroundService
{
    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), clock);

        do
        {
            try
            {
                await services.GetRequiredService<AgentCallStore>().CleanAsync(clock.GetUtcNow(), stoppingToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                LogFailed(exception);
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    [LoggerMessage(EventId = 9412, Level = LogLevel.Warning, Message = "Cleaning up AI agent calls failed")]
    private partial void LogFailed(Exception exception);
}
