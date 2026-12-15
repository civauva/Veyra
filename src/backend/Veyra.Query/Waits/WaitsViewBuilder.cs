using Veyra.Core.Activity;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Query.Metrics;
using Veyra.Query.Queries;
using Veyra.Query.Waits.Api;

namespace Veyra.Query.Waits;

/// <summary>
/// Builds a SQL Server's waits by hour and the statements that waited in a pick of it (ADR 0058): the first from the
/// wait totals the server reports, the second from the live view's reads every 30 seconds, with each statement's runs
/// and advice from the Queries tab's own reads (ADR 0020, ADR 0044).
/// </summary>
/// <param name="search">The stored metrics.</param>
/// <param name="waited">The statements the live view saw waiting.</param>
/// <param name="queries">The statements' figures, plans, and advice.</param>
/// <param name="clock">The clock that decides what now is.</param>
internal sealed class WaitsViewBuilder(
    IMetricSearch search,
    IWaitedStatements waited,
    QueriesViewBuilder queries,
    TimeProvider clock)
{
    /// <summary>The most waiting session reads a pick reads, the newest first, so its cost is bounded.</summary>
    public const int MaxSamples = 100_000;

    // The most statements a pick lists, each sorted by the column asked for before the cut.
    private const int _maxStatements = 100;

    // A wait type per series: SQL Server has about a thousand, and the receiver sends those that waited.
    private const int _maxSeries = 5_000;

    private readonly MetricReader _reader = new(search);

    /// <summary>Builds the waits by hour.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="span">The window and the steps asked for; a week in hours by default steps.</param>
    /// <param name="group"><see cref="WaitsView.ByType"/> or <see cref="WaitsView.ByCategory"/>.</param>
    /// <param name="system">Whether the idle waits of the server's background tasks are listed (VEY-64).</param>
    /// <param name="limit">The most rows.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The waits, or null when the server reported no waits within the window.</returns>
    public async Task<WaitsByHourResponse?> ByHourAsync(
        string engine,
        string server,
        MetricSpan span,
        string group,
        bool system,
        int limit,
        CancellationToken cancellationToken)
    {
        var window = MetricWindow.Of(span, clock.GetUtcNow());
        var series = await search.FindSeriesAsync(
            new MetricSeriesQuery(
                window.Start,
                Names: [SqlServerNames.WaitTime],
                Limit: _maxSeries,
                Block: TelemetryBlock.Database(engine, server)),
            cancellationToken);

        return series.Count == 0
            ? null
            : WaitsView.ByHour(await _reader.ReadAsync(series, window, cancellationToken), group, system, limit);
    }

    /// <summary>The statements that waited in a pick, ranked by the column asked for.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="from">The start of the pick.</param>
    /// <param name="to">The end of the pick.</param>
    /// <param name="types">The wait types picked; every type when null.</param>
    /// <param name="sort">The order of the rows.</param>
    /// <param name="limit">The most rows.</param>
    /// <param name="access">The person's access, whose teams may hide SQL text (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The statements.</returns>
    public async Task<WaitedStatementsResponse> StatementsAsync(
        string engine,
        string server,
        DateTimeOffset from,
        DateTimeOffset to,
        IReadOnlyList<string>? types,
        WaitSort sort,
        int limit,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(sort);

        var block = TelemetryBlock.Database(engine, server);
        var window = MetricWindow.Of(new MetricSpan(null, from, to), clock.GetUtcNow());
        var cut = Math.Min(limit, _maxStatements);
        StatementSeriesTotals? totals = null;
        WaitedStatements statements;

        if (sort.Stored is { } order)
        {
            statements = await waited.ListAsync(
                block.Name,
                from,
                to,
                types,
                MaxSamples,
                order,
                null,
                cut,
                cancellationToken);
        }
        else
        {
            // Runs come from the statements' own figures, so every statement that waited is ranked by them, and only
            // the top is read whole. The totals are read once, for the ranking and the advice.
            var waitedReading = waited.WaitedAsync(block.Name, from, to, types, MaxSamples, cancellationToken);
            var totalsReading = queries.StatementTotalsAsync(block, window, cancellationToken);

            await Task.WhenAll(waitedReading, totalsReading);

            var waitedBy = await waitedReading;
            totals = await totalsReading;
            var top = sort.Top(waitedBy, QueriesViewBuilder.Runs(totals, [.. waitedBy.Keys]), cut);
            statements = await waited.ListAsync(
                block.Name,
                from,
                to,
                types,
                MaxSamples,
                WaitedOrder.MostWaited,
                top,
                cut,
                cancellationToken);
        }

        // The statements' runs and advice over the same pick, read as the Queries tab reads a period.
        var advised = await queries.AdviseAsync(
            block,
            window,
            totals,
            // A command has no query hash, so no runs or advice.
            [.. statements.Statements.Select(statement => statement.QueryHash).Where(hash => hash.Length > 0)],
            cancellationToken);

        return new WaitedStatementsResponse(
            from,
            to,
            types ?? [],
            statements.Read,
            MaxSamples,
            sort.Name,
            WaitsView.Statements(statements, advised, sort, limit, access));
    }
}
