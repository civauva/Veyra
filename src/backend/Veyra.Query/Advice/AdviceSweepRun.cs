using System.Collections.Concurrent;
using Microsoft.Extensions.Logging;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Query.Metrics;

namespace Veyra.Query.Advice;

/// <summary>
/// One run of the advice sweep (VEY-208, ADR 0067): reads the SQL Servers read longest ago, at most
/// <see cref="MaxServers"/>, and hands each one's findings and tuning advice to the Alerting module, which keeps their
/// first and last sighting. A server that fails to read is skipped until its turn comes again; the others go on.
/// </summary>
/// <param name="search">The stored metrics, for the SQL Servers that send telemetry.</param>
/// <param name="reader">Reads one server's findings and tuning advice.</param>
/// <param name="writer">Stores them.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="logger">Receives a server that failed to read.</param>
internal sealed partial class AdviceSweepRun(
    IMetricSearch search,
    IServerAdviceReader reader,
    IFindingWriter writer,
    TimeProvider clock,
    ILogger<AdviceSweepRun> logger)
{
    /// <summary>The most servers one run reads, so a run stays short however many servers there are.</summary>
    public const int MaxServers = 20;

    /// <summary>
    /// How long ago a server must have sent telemetry to be read. A server that stopped sending is read until then, so
    /// its findings go as its pages' figures do.
    /// </summary>
    public static readonly TimeSpan SeenWithin = TimeSpan.FromDays(7);

    private static readonly AlertBlockKind[] _databases = [AlertBlockKind.Database];

    // When each server was last read, by its block name. Kept in memory: after a restart every server is unread, and
    // the first runs read them in name order.
    private readonly ConcurrentDictionary<string, DateTimeOffset> _read = new(StringComparer.Ordinal);

    /// <summary>Runs the sweep once.</summary>
    /// <param name="cancellationToken">Cancels the run.</param>
    /// <returns>How many servers were read, how many of them failed, and how many findings they had.</returns>
    public async Task<AdviceSweepResult> RunAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var blocks = await search.ListBlocksAsync(_databases, now, cancellationToken);
        var servers = Pick(blocks, _read, now);
        var failed = 0;
        var findings = 0;

        foreach (var server in servers)
        {
            var (engine, name) = Split(server.Block.Name);

            try
            {
                var advice = await reader.ReadAsync(engine, name, cancellationToken);
                var at = clock.GetUtcNow();

                await writer.ReplaceAsync(
                    new FindingSet(
                        FindingSources.SqlServer,
                        server.Environment,
                        AlertBlockKind.Database,
                        server.Block.Name,
                        at,
                        advice.Findings),
                    cancellationToken);
                await writer.ReplaceAsync(
                    new FindingSet(
                        FindingSources.Tuning,
                        server.Environment,
                        AlertBlockKind.Database,
                        server.Block.Name,
                        at,
                        advice.Tuning),
                    cancellationToken);

                findings += advice.Findings.Count + advice.Tuning.Count;
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                LogServerFailed(exception, server.Block.Name);
                failed++;
            }

            // A server that failed waits for its turn like the others, so it never holds the rest back.
            _read[server.Block.Name] = now;
        }

        return new AdviceSweepResult(servers.Count, failed, findings);
    }

    /// <summary>
    /// The servers one run reads: the SQL Servers that sent telemetry within <see cref="SeenWithin"/>, those never
    /// read first, then those read longest ago, alike ones by name, at most <see cref="MaxServers"/>. A server seen in
    /// several environments is read once, in the one it sent to last. Pure.
    /// </summary>
    /// <param name="blocks">The database servers the metrics hold.</param>
    /// <param name="read">When each server was last read, by its block name.</param>
    /// <param name="now">The current time.</param>
    /// <returns>The servers, in the order to read them.</returns>
    public static IReadOnlyList<MetricBlockSeen> Pick(
        IReadOnlyList<MetricBlockSeen> blocks,
        IReadOnlyDictionary<string, DateTimeOffset> read,
        DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(blocks);
        ArgumentNullException.ThrowIfNull(read);

        return
        [
            .. blocks
                .Where(block => block.Block.Kind == AlertBlockKind.Database
                    && block.Block.Name.StartsWith(SqlServerNames.Engine + " ", StringComparison.OrdinalIgnoreCase)
                    && block.LastSeen >= now - SeenWithin)
                .GroupBy(block => block.Block.Name, StringComparer.Ordinal)
                .Select(group => group.MaxBy(block => block.LastSeen)!)
                .OrderBy(block => read.TryGetValue(block.Block.Name, out var at) ? at : DateTimeOffset.MinValue)
                .ThenBy(block => block.Block.Name, StringComparer.Ordinal)
                .Take(MaxServers),
        ];
    }

    // A database server's block is its engine and server, such as "microsoft.sql_server sql-01".
    private static (string Engine, string Server) Split(string block)
    {
        var parts = block.Split(' ', 2);

        return (parts[0], parts.Length > 1 ? parts[1] : "");
    }

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "The advice sweep could not read {Server}; it is read again on its next turn")]
    private partial void LogServerFailed(Exception exception, string server);
}
