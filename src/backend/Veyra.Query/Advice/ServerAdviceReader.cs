using Veyra.Query.Queries;
using Veyra.Query.Server;
using Veyra.Query.Storage;

namespace Veyra.Query.Advice;

/// <summary>
/// Reads one SQL Server for the advice sweep (ADR 0067) with the builders its pages use, so the list and the pages
/// never disagree about what is wrong: the Server area over the last hour, the configuration, the storage and the index
/// advice without the server's own databases, as the pages show them by default, and the tuning list over the last 24
/// hours.
/// </summary>
/// <param name="serverView">Builds the Server area.</param>
/// <param name="configuration">Builds the configuration and security posture.</param>
/// <param name="storage">Builds the databases and volumes.</param>
/// <param name="indexes">Builds the index and statistics advice.</param>
/// <param name="queries">Builds the tuning list.</param>
internal sealed class ServerAdviceReader(
    ServerViewBuilder serverView,
    ConfigurationViewBuilder configuration,
    StorageViewBuilder storage,
    IndexViewBuilder indexes,
    QueriesViewBuilder queries) : IServerAdviceReader
{
    /// <summary>The window of the Server area's findings: its figures are of the last minutes.</summary>
    public const string ServerRange = "1h";

    /// <summary>The window of the tuning list (ADR 0067).</summary>
    public const string TuningRange = "24h";

    /// <inheritdoc />
    public async Task<ServerAdvice> ReadAsync(string engine, string server, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(engine);
        ArgumentNullException.ThrowIfNull(server);

        // One read after another, so a sweep of many servers never holds many connections at once.
        var view = await serverView.ServerAsync(engine, server, ServerRange, false, cancellationToken);
        var settings = await configuration.ConfigurationAsync(engine, server, cancellationToken);
        var databases = await storage.StorageAsync(engine, server, false, cancellationToken);
        var advice = await indexes.IndexesAsync(engine, server, false, false, cancellationToken);
        var tuning = await queries.TuningAsync(engine, server, TuningRange, false, cancellationToken);

        return new ServerAdvice(
            ServerFindings.Of(engine, server, view, settings, databases, advice),
            ServerFindings.Tuning(engine, server, tuning));
    }
}
