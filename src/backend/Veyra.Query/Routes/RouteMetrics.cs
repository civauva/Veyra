using Veyra.Core.Metrics;
using Veyra.Query.Metrics;
using Veyra.Query.Metrics.Api;
using Veyra.Query.Routes.Api;

namespace Veyra.Query.Routes;

/// <summary>
/// Turns a service's request duration histograms (<c>http.server.request.duration</c>, ADR 0010) into the route
/// instruments of ADR 0058: the latency heat map, the Routes table, and a route's own figures. The buckets are the
/// ones the SDKs sent, added up per step on the server, so the browser never buckets a request. Pure; tested without
/// a database.
/// </summary>
internal static class RouteMetrics
{
    /// <summary>The most rows of the Routes table; a service with more routes is a misconfigured route template.</summary>
    public const int MaxRows = 500;

    /// <summary>The rows of the Simple view (ADR 0058): one short list.</summary>
    public const int SimpleRows = 5;

    /// <summary>What a request without a route template is listed as, as on the service's page.</summary>
    public const string NoRoute = "(none)";

    /// <summary>The route a request duration series counts.</summary>
    /// <param name="series">The series.</param>
    /// <returns>Its <c>http.route</c>, or <see cref="NoRoute"/>.</returns>
    public static string RouteOf(MetricSeries series) => MetricNames.Attribute(series, "http.route") ?? NoRoute;

    /// <summary>The HTTP method a request duration series counts, in the new or the old conventions.</summary>
    /// <param name="series">The series.</param>
    /// <returns>The method, or null when the SDK records none.</returns>
    public static string? MethodOf(MetricSeries series) =>
        MetricNames.Attribute(series, "http.request.method", "http.method");

    /// <summary>Builds the heat map of the requests the series counted, step by step.</summary>
    /// <param name="data">The chosen request duration series over the window.</param>
    /// <returns>The map, with a column for every step of the window.</returns>
    public static LatencyMapResponse LatencyMap(SeriesData data)
    {
        ArgumentNullException.ThrowIfNull(data);

        var window = data.Window;
        var series = data.Named(MetricNames.RequestDuration).ToList();
        var scale = Scale(series);
        var steps = data.Increases(series);
        var bounds = CommonBounds(steps.Where(pair => pair.Key >= window.Start).Select(pair => pair.Value));
        var empty = new long[bounds.Count + 1];

        var columns = window.Starts
            .Select(start =>
            {
                // A step whose series sent other bounds cannot share the map's rows; it is drawn empty rather than
                // with its counts in the wrong rows.
                if (!steps.TryGetValue(start, out var step) || !step.Bounds.SequenceEqual(bounds))
                {
                    return new LatencyColumnResponse(start, empty, 0, null);
                }

                long[] counts = [.. step.Counts.Select(count => Math.Max(0, count))];
                var requests = counts.Sum();

                return requests == 0
                    ? new LatencyColumnResponse(start, empty, 0, null)
                    : new LatencyColumnResponse(start, counts, requests, Milliseconds(step.Quantile(0.95), scale));
            })
            .ToList();

        return new LatencyMapResponse(
            window.Range,
            (int)window.Bucket.TotalSeconds,
            [.. bounds.Select(bound => bound * scale)],
            columns,
            columns.Sum(column => column.Requests),
            columns.SelectMany(column => column.Counts).DefaultIfEmpty().Max())
        {
            From = window.From,
            To = window.End,
        };
    }

    /// <summary>Builds the Routes table: every route with its figures over the pick and its usual ones.</summary>
    /// <param name="data">
    /// The service's request duration series over the window and the equally long period before it
    /// (<see cref="MetricWindow.AndBefore"/>).
    /// </param>
    /// <param name="window">The window itself.</param>
    /// <param name="pick">The pick inside the window the figures cover; null for the whole window.</param>
    /// <param name="sort">The order of the rows.</param>
    /// <param name="simple">Whether to keep the first <see cref="SimpleRows"/>, for the Simple view.</param>
    /// <returns>The table.</returns>
    public static RouteTableResponse Table(
        SeriesData data,
        MetricWindow window,
        RoutePick? pick,
        RouteSort sort,
        bool simple)
    {
        ArgumentNullException.ThrowIfNull(data);
        ArgumentNullException.ThrowIfNull(window);
        ArgumentNullException.ThrowIfNull(sort);

        var (from, to) = Within(window, pick);
        var rows = data.Named(MetricNames.RequestDuration)
            .GroupBy(series => (Method: MethodOf(series), Route: RouteOf(series)))
            .Select(group => Row(data, window, from, to, group.Key.Method, group.Key.Route, [.. group], pick))
            .Where(row => row.Requests > 0)
            .ToList();
        var seconds = rows.Sum(row => row.TotalSeconds);

        rows = [.. rows.Select(row => row with { ShareOfTime = seconds > 0 ? row.TotalSeconds / seconds : null })];

        return new RouteTableResponse(
            window.Range,
            (int)window.Bucket.TotalSeconds,
            sort.Name,
            rows.Count,
            [.. Sorted(rows, sort).Take(simple ? SimpleRows : MaxRows)])
        {
            From = window.From,
            To = window.End,
            PickFrom = from,
            PickTo = to,
        };
    }

    /// <summary>Builds one route's figures and lines over the window, against the period before.</summary>
    /// <param name="data">The route's series over the window and the period before it.</param>
    /// <param name="window">The window itself.</param>
    /// <param name="method">The method asked for, or null for every method of the route.</param>
    /// <param name="route">The route.</param>
    /// <returns>The figures.</returns>
    public static RouteFiguresResponse Route(SeriesData data, MetricWindow window, string? method, string route)
    {
        ArgumentNullException.ThrowIfNull(data);
        ArgumentNullException.ThrowIfNull(window);

        var series = data.Named(MetricNames.RequestDuration).ToList();
        var scale = Scale(series);
        var (from, to) = Within(window, null);
        var row = Row(data, window, from, to, method, route, series);
        var steps = data.Increases(series);
        var before = Total(steps, window.Start - Length(window), window.Start);
        var beforeErrors = Total(
            data.Increases(series.Where(ServiceView.IsServerError)),
            window.Start - Length(window),
            window.Start);
        var minutes = window.Bucket.TotalMinutes;

        Dictionary<DateTimeOffset, double> PerMinute(Func<int, bool> status) =>
            data.Increases(series.Where(one => ServiceView.StatusCode(one) is { } code && status(code)))
                .ToDictionary(pair => pair.Key, pair => pair.Value.Count / minutes);

        return new RouteFiguresResponse(
            row,
            before is { Count: > 0 } ? (beforeErrors?.Count ?? 0) / (double)before.Count : null,
            [
                window.Line("p50", Quantiles(steps, 0.5, scale)),
                window.Line("p95", Quantiles(steps, 0.95, scale)),
                window.Line("p99", Quantiles(steps, 0.99, scale)),
            ],
            [
                window.Line("ok", PerMinute(code => code < 400)),
                window.Line("4xx", PerMinute(code => code is >= 400 and < 500)),
                window.Line("5xx", PerMinute(code => code >= 500)),
            ],
            window.Range,
            (int)window.Bucket.TotalSeconds)
        {
            From = window.From,
            To = window.End,
        };
    }

    // One route's row: its figures over the steps from-to, and its usual ones over the period before the window.
    private static RouteRowResponse Row(
        SeriesData data,
        MetricWindow window,
        DateTimeOffset from,
        DateTimeOffset to,
        string? method,
        string route,
        List<MetricSeries> series,
        RoutePick? pick = null)
    {
        var scale = Scale(series);
        var steps = data.Increases(series);
        var picked = Band(Total(steps, from, to), pick, scale);
        var errors = Band(Total(data.Increases(series.Where(ServiceView.IsServerError)), from, to), pick, scale);
        var before = Total(steps, window.Start - Length(window), window.Start);
        var minutes = window.Starts.Count(start => start >= from && start < to) * window.Bucket.TotalMinutes;
        var count = picked?.Count ?? 0;

        return new RouteRowResponse(
            method,
            route,
            count,
            minutes > 0 ? count / minutes : 0,
            count > 0 ? (errors?.Count ?? 0) / (double)count : null,
            Milliseconds(picked?.Quantile(0.5), scale),
            Milliseconds(picked?.Quantile(0.95), scale),
            Milliseconds(picked?.Quantile(0.99), scale),
            Seconds(picked, scale),
            null,
            before is null ? null : before.Count / Length(window).TotalMinutes,
            Milliseconds(before?.Quantile(0.95), scale),
            window.Line("p95", Quantiles(steps, 0.95, scale)));
    }

    // The steps a pick covers: from the start of the step it starts in to its end, never outside the window.
    private static (DateTimeOffset From, DateTimeOffset To) Within(MetricWindow window, RoutePick? pick)
    {
        if (pick is null)
        {
            return (window.Start, window.End);
        }

        var bucket = window.Bucket.Ticks;
        var start = new DateTimeOffset(pick.From.UtcTicks - (pick.From.UtcTicks % bucket), TimeSpan.Zero);

        return (start < window.Start ? window.Start : start, pick.To > window.End ? window.End : pick.To);
    }

    // Only the buckets wholly inside a pick's band of durations, as the heat map's cells hold them; the sum the SDK
    // sent covers every bucket, so it is left out and the time is estimated from the buckets kept.
    private static Distribution? Band(Distribution? distribution, RoutePick? pick, double scale)
    {
        if (distribution is null || pick is null || (pick.LowMs is null && pick.HighMs is null))
        {
            return distribution;
        }

        // A bound may come back through a browser as 99.99999 for 100; a hair of slack keeps the bucket it names.
        var low = (pick.LowMs ?? 0) - 1e-6;
        var high = (pick.HighMs ?? double.PositiveInfinity) + 1e-6;
        var bounds = distribution.Bounds;
        var counts = distribution.Counts
            .Select((count, index) =>
            {
                var lower = index == 0 ? 0 : bounds[index - 1] * scale;
                var upper = index < bounds.Count ? bounds[index] * scale : double.PositiveInfinity;

                return lower >= low && upper <= high ? count : 0;
            })
            .ToArray();

        return new Distribution(bounds, counts, null);
    }

    private static IEnumerable<RouteRowResponse> Sorted(List<RouteRowResponse> rows, RouteSort sort)
    {
        if (sort.Column == "route")
        {
            var byRoute = sort.Descending
                ? rows.OrderByDescending(row => row.Route, StringComparer.Ordinal)
                : rows.OrderBy(row => row.Route, StringComparer.Ordinal);

            return byRoute.ThenBy(row => row.Method, StringComparer.Ordinal);
        }

        Func<RouteRowResponse, double?> key = sort.Column switch
        {
            "requests" => row => row.Requests,
            "errors" => row => row.ErrorRatio,
            "p50" => row => row.P50Ms,
            "p99" => row => row.P99Ms,
            "share" => row => row.ShareOfTime,
            _ => row => row.P95Ms,
        };

        // Rows without the figure come last either way, so a sort never opens on empty cells.
        var withFigure = rows.OrderBy(row => key(row) is null);
        var ordered = sort.Descending ? withFigure.ThenByDescending(key) : withFigure.ThenBy(key);

        return ordered.ThenBy(row => row.Route, StringComparer.Ordinal).ThenBy(row => row.Method, StringComparer.Ordinal);
    }

    private static Distribution? Total(
        Dictionary<DateTimeOffset, Distribution> steps,
        DateTimeOffset from,
        DateTimeOffset to) =>
        steps.Where(pair => pair.Key >= from && pair.Key < to)
            .Select(pair => pair.Value)
            .Aggregate((Distribution?)null, (sum, next) => sum is null ? next : sum.Add(next));

    private static Dictionary<DateTimeOffset, double> Quantiles(
        Dictionary<DateTimeOffset, Distribution> steps,
        double quantile,
        double scale) =>
        steps.Select(pair => (pair.Key, Value: pair.Value.Quantile(quantile)))
            .Where(pair => pair.Value is not null)
            .ToDictionary(pair => pair.Key, pair => pair.Value!.Value * scale);

    // The bounds most requests were counted with: series of one service normally agree, and a step that disagrees is
    // drawn empty rather than mixed in.
    private static IReadOnlyList<double> CommonBounds(IEnumerable<Distribution> steps) =>
        steps.GroupBy(step => string.Join(';', step.Bounds))
            .Select(group => (group.First().Bounds, Requests: group.Sum(step => step.Count)))
            .OrderByDescending(group => group.Requests)
            .Select(group => group.Bounds)
            .FirstOrDefault() ?? [];

    // The time the requests took: the sum the SDK sent, or, without it, each bucket's requests at its middle and those
    // above the highest bound at that bound.
    private static double Seconds(Distribution? distribution, double scale)
    {
        if (distribution is null)
        {
            return 0;
        }

        var sum = distribution.Sum ?? Estimate(distribution);

        return sum * scale / 1000;
    }

    private static double Estimate(Distribution distribution)
    {
        var total = 0d;

        for (var index = 0; index < distribution.Counts.Count; index++)
        {
            var count = Math.Max(0, distribution.Counts[index]);

            if (count == 0 || distribution.Bounds.Count == 0)
            {
                continue;
            }

            var middle = index >= distribution.Bounds.Count
                ? distribution.Bounds[^1]
                : (index == 0 ? Math.Max(0, distribution.Bounds[0]) / 2
                    : (distribution.Bounds[index - 1] + distribution.Bounds[index]) / 2);

            total += count * middle;
        }

        return total;
    }

    // The SDKs record seconds, as the conventions ask; an older one that sends milliseconds says so in the unit.
    private static double Scale(IEnumerable<MetricSeries> series) =>
        series.FirstOrDefault()?.Unit == "ms" ? 1 : 1000;

    private static double? Milliseconds(double? value, double scale) => value * scale;

    private static TimeSpan Length(MetricWindow window) => window.Bucket * window.Starts.Count;
}
