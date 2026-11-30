using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Topology;

namespace Veyra.Query.Metrics;

/// <summary>
/// Decides whether a person sees a database server (ADR 0047): by the environment it is registered with on Settings,
/// or, for a server no agent reads, by the environments its metrics name; and within them, by whether its block,
/// <c>database:environment:engine server</c>, is one the person sees.
/// </summary>
/// <param name="reads">The servers the agents read, with their registered environments.</param>
/// <param name="search">The metric series, for a server no agent reads.</param>
/// <param name="clock">The clock, for how far back a server's series count.</param>
internal sealed class DatabaseServerScope(IAgentReads reads, IMetricSearch search, TimeProvider clock)
{
    // A server whose series last named an environment longer ago than the widest window has nothing left to show.
    private static readonly TimeSpan _seenWithin = TimeSpan.FromDays(31);

    /// <summary>Whether the person sees a server.</summary>
    /// <param name="scope">The environments the person sees.</param>
    /// <param name="engine">The server's engine, as in its route, for example <c>postgresql</c>.</param>
    /// <param name="server">The server's name.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>Whether they do; always for a person who sees every environment.</returns>
    public async Task<bool> SeesAsync(
        ReadScope scope,
        string engine,
        string server,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(scope);

        if (!scope.IsLimited)
        {
            return true;
        }

        var registered = (await reads.ListAsync(cancellationToken))
            .Where(read => read.Engine == engine && read.Server == server)
            .ToList();

        if (registered.Count > 0)
        {
            return registered.Any(read => scope.SeesBlock(
                AlertBlockKind.Database,
                read.Environment,
                TelemetryBlock.Database(engine, server).Name));
        }

        var series = await search.FindSeriesAsync(
            new MetricSeriesQuery(
                clock.GetUtcNow() - _seenWithin,
                Limit: 1,
                Block: TelemetryBlock.Database(engine, server),
                Environments: scope.Visible,
                Blocks: scope.Blocks),
            cancellationToken);

        return series.Count > 0;
    }
}
