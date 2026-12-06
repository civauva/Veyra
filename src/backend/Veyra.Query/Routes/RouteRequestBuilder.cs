using Veyra.Core.Security;
using Veyra.Core.Traces;
using Veyra.Query.Routes.Api;

namespace Veyra.Query.Routes;

/// <summary>
/// Reads a route's requests for its own page (ADR 0058): the dots, the table, and where the time goes. Each read is
/// bounded by the requests it reads, newest first, so it costs the same however busy the window was.
/// </summary>
/// <param name="search">The stored requests and their calls.</param>
internal sealed class RouteRequestBuilder(IRouteRequestSearch search)
{
    /// <summary>The dots of the route's requests.</summary>
    /// <param name="query">The window, the route, and the filters.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The dots.</returns>
    public async Task<RequestPointsResponse> PointsAsync(RouteRequestQuery query, CancellationToken cancellationToken) =>
        RouteRequestsView.Points(
            await search.ListRequestsAsync(query, RouteRequestsView.MaxRead, cancellationToken),
            RouteRequestsView.MaxPoints);

    /// <summary>The route's slowest or newest requests, each with its span count and what it waited on.</summary>
    /// <param name="query">The window, the route, and the filters.</param>
    /// <param name="order"><see cref="RouteRequestOrder.Slowest"/> or <see cref="RouteRequestOrder.Newest"/>.</param>
    /// <param name="limit">The most rows.</param>
    /// <param name="access">The person's access, whose teams may hide SQL text (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The table.</returns>
    public async Task<RouteRequestsResponse> RequestsAsync(
        RouteRequestQuery query,
        string order,
        int limit,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var read = await search.ListRequestsAsync(query, RouteRequestsView.MaxRead, cancellationToken);
        var rows = RouteRequestsView.Pick(read, order, limit);

        if (rows.Count == 0)
        {
            return RouteRequestsView.Requests(read.Count, order, rows, [], new Dictionary<string, int>());
        }

        var calling = search.ListCallsAsync(query.Service, rows, cancellationToken);
        var counting = search.CountSpansAsync(
            [.. rows.Select(row => row.TraceId).Distinct(StringComparer.Ordinal)],
            rows.Min(row => row.Start),
            rows.Max(row => row.Start + row.Duration),
            cancellationToken);

        await Task.WhenAll(calling, counting);

        return RouteRequestsView.Requests(
            read.Count,
            order,
            rows,
            RouteRequestsView.Hide(await calling, access),
            await counting);
    }

    /// <summary>Where the route's time goes, now and in the equally long period before.</summary>
    /// <param name="query">The window and the route; the duration and failure filters are not used.</param>
    /// <param name="access">The person's access, whose teams may hide SQL text (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The parts.</returns>
    public Task<RouteTimeResponse> TimeAsync(
        RouteRequestQuery query,
        CallerAccess access,
        CancellationToken cancellationToken) =>
        TimeAsync(query, access, RouteRequestsView.MaxParts, cancellationToken);

    /// <summary>Where the route's time goes, with as many parts listed one by one as asked.</summary>
    /// <param name="query">The window and the route; the duration and failure filters are not used.</param>
    /// <param name="access">The person's access, whose teams may hide SQL text (ADR 0047).</param>
    /// <param name="maxParts">The parts listed one by one; the rest fold into <c>others</c>.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The parts.</returns>
    public async Task<RouteTimeResponse> TimeAsync(
        RouteRequestQuery query,
        CallerAccess access,
        int maxParts,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var whole = query with { FailedOnly = false, MinDuration = null, MaxDuration = null };
        var length = query.To - query.From;
        var readingNow = search.ListRequestsAsync(whole, RouteRequestsView.MaxTimeRequests, cancellationToken);
        var readingBefore = search.ListRequestsAsync(
            whole with { From = query.From - length, To = query.From },
            RouteRequestsView.MaxTimeRequests,
            cancellationToken);
        var now = await readingNow;
        var before = await readingBefore;
        var callingNow = search.ListCallsAsync(query.Service, now, cancellationToken);
        var callingBefore = search.ListCallsAsync(query.Service, before, cancellationToken);

        await Task.WhenAll(callingNow, callingBefore);

        return RouteRequestsView.Time(
            now,
            RouteRequestsView.Hide(await callingNow, access),
            before,
            RouteRequestsView.Hide(await callingBefore, access),
            maxParts);
    }
}
