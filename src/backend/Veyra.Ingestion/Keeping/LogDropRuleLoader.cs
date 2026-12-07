using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Veyra.Ingestion.Keeping;

/// <summary>
/// Reads the drop rules when Veyra starts, and again every few minutes, so a rule saved by another instance or before
/// the database answered applies too (ADR 0060 section 7). Until the first read succeeds nothing is dropped.
/// </summary>
/// <param name="store">The rules.</param>
/// <param name="clock">The clock for the waits.</param>
/// <param name="logger">Says when the rules could not be read.</param>
internal sealed partial class LogDropRuleLoader(
    LogDropRuleStore store,
    TimeProvider clock,
    ILogger<LogDropRuleLoader> logger) : BackgroundService
{
    // Soon after a failure, as when the migrations have not run yet; then seldom, since a save applies at once.
    private static readonly TimeSpan _retry = TimeSpan.FromSeconds(15);

    private static readonly TimeSpan _again = TimeSpan.FromMinutes(5);

    /// <inheritdoc/>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var wait = _again;

            try
            {
                await store.LoadAsync(stoppingToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                LogLoadFailed(exception);
                wait = _retry;
            }

            try
            {
                await Task.Delay(wait, clock, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "The drop rules could not be read; trying again shortly")]
    private partial void LogLoadFailed(Exception exception);
}
