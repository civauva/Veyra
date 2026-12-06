using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Query.Metrics;
using Veyra.Query.Routes.Api;

namespace Veyra.Query.Routes;

/// <summary>
/// Reads a service's request duration histograms for the route instruments of ADR 0058: the latency heat map, the
/// Routes table, and a route's own figures. Each read finds the service's series once and reads their buckets once,
/// at the step the window and the chart's width ask for (ADR 0015).
/// </summary>
/// <param name="search">The stored metrics.</param>
/// <param name="clock">The clock that decides what now is.</param>
internal sealed class RouteViewBuilder(IMetricSearch search, TimeProvider clock)
{
    // A series per route, status, method, and instance: room for hundreds of routes on dozens of instances.
    private const int _maxSeries = 10_000;

    private readonly MetricReader _reader = new(search);

    /// <summary>Builds the latency heat map of a service, or of one of its routes.</summary>
    /// <param name="selection">The service, and optionally its environment, route, and method.</param>
    /// <param name="span">The window and the steps asked for (ADR 0022, ADR 0058).</param>
    /// <param name="scope">The environments and blocks the person sees (ADR 0047); only their series are read.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The map, or null when the selection sent no request durations within the window.</returns>
    public async Task<LatencyMapResponse?> LatencyMapAsync(
        RouteSelection selection,
        MetricSpan span,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        var window = MetricWindow.Of(span, clock.GetUtcNow());
        var series = await FindAsync(selection, window.Start, scope, cancellationToken);

        return series.Count == 0
            ? null
            : RouteMetrics.LatencyMap(await _reader.ReadAsync(series, window, cancellationToken));
    }

    /// <summary>Builds the Routes table of a service.</summary>
    /// <param name="selection">The service and optionally its environment; a route or method in it is not used.</param>
    /// <param name="span">The window and the steps of the sparklines.</param>
    /// <param name="pick">The pick inside the window the figures cover; null for the whole window.</param>
    /// <param name="sort">The order of the rows.</param>
    /// <param name="simple">Whether to keep the five rows of the Simple view.</param>
    /// <param name="scope">The environments and blocks the person sees (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The table, or null when the service sent no request durations within the window or before it.</returns>
    public async Task<RouteTableResponse?> TableAsync(
        RouteSelection selection,
        MetricSpan span,
        RoutePick? pick,
        RouteSort sort,
        bool simple,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(selection);

        var window = MetricWindow.Of(span, clock.GetUtcNow());
        var both = window.AndBefore();
        var series = await FindAsync(
            selection with { Route = null, Method = null },
            both.Start,
            scope,
            cancellationToken);

        return series.Count == 0
            ? null
            : RouteMetrics.Table(await _reader.ReadAsync(series, both, cancellationToken), window, pick, sort, simple);
    }

    /// <summary>Builds one route's figures and lines.</summary>
    /// <param name="selection">The service, the route, and optionally the method and environment.</param>
    /// <param name="span">The window and the steps of the lines.</param>
    /// <param name="scope">The environments and blocks the person sees (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The figures, or null when the route sent no request durations within the window or before it.</returns>
    public async Task<RouteFiguresResponse?> RouteAsync(
        RouteSelection selection,
        MetricSpan span,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(selection);

        var window = MetricWindow.Of(span, clock.GetUtcNow());
        var both = window.AndBefore();
        var series = await FindAsync(selection, both.Start, scope, cancellationToken);

        return series.Count == 0 || selection.Route is null
            ? null
            : RouteMetrics.Route(
                await _reader.ReadAsync(series, both, cancellationToken),
                window,
                selection.Method,
                selection.Route);
    }

    // The service's request durations the person sees, narrowed to the route and method asked for. Without an
    // environment, the service in every one, as its page reads it (VEY-111).
    private async Task<List<MetricSeries>> FindAsync(
        RouteSelection selection,
        DateTimeOffset seenSince,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(selection);
        ArgumentNullException.ThrowIfNull(scope);

        var series = await search.FindSeriesAsync(
            new MetricSeriesQuery(
                seenSince,
                Names: [MetricNames.RequestDuration],
                ServiceName: selection.Service,
                Environment: selection.Environment,
                Limit: _maxSeries,
                Environments: scope.Visible,
                Blocks: scope.Blocks),
            cancellationToken);

        return
        [
            .. series.Where(one => (selection.Environment is null || one.Environment == selection.Environment)
                && (selection.Route is null || RouteMetrics.RouteOf(one) == selection.Route)
                && (selection.Method is null || RouteMetrics.MethodOf(one) == selection.Method)),
        ];
    }
}
