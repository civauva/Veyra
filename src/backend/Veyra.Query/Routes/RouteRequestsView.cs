using Veyra.Core.Security;
using Veyra.Core.Traces;
using Veyra.Query.Routes.Api;

namespace Veyra.Query.Routes;

/// <summary>
/// Turns a route's requests and their calls into what its page draws (ADR 0058): the dots, the slowest or newest
/// requests with what each waited on, and where the time goes against the period before. Pure; tested without a
/// database.
/// </summary>
internal static class RouteRequestsView
{
    /// <summary>The most requests the dots and the table read, newest first, as the trace chart reads (ADR 0057).</summary>
    public const int MaxRead = 20_000;

    /// <summary>The most requests of each period where the time goes reads, as the routes of a service do (ADR 0035).</summary>
    public const int MaxTimeRequests = 2_000;

    /// <summary>About one dot per pixel of a wide chart; failed and slow requests are always among them.</summary>
    public const int MaxPoints = 1_500;

    /// <summary>The parts listed one by one, the service's own code included; the rest fold into one.</summary>
    public const int MaxParts = 6;

    /// <summary>The most parts listed when every part is asked for, as "Everything else" opens its targets.</summary>
    public const int MostParts = 50;

    // A request that ran one statement this many times or more is an N+1 (ADR 0035).
    private const int _nPlusOne = 10;

    /// <summary>
    /// Picks the dots: every failed request and every one at least as slow as the 95th percentile, then an even
    /// sample of the rest, oldest first.
    /// </summary>
    /// <param name="read">The requests read, newest first.</param>
    /// <param name="maxPoints">The most dots.</param>
    /// <returns>The dots and the figures of every request read.</returns>
    public static RequestPointsResponse Points(IReadOnlyList<RouteRequest> read, int maxPoints)
    {
        ArgumentNullException.ThrowIfNull(read);

        if (read.Count == 0)
        {
            return new RequestPointsResponse([], 0, MaxRead, null, 0, 0);
        }

        // Nearest rank: the duration that 95 of 100 requests did not exceed, as the trace chart has it.
        var sorted = read.Select(request => request.Duration).Order().ToList();
        var p95 = sorted[(int)Math.Ceiling(sorted.Count * 0.95) - 1];
        var notable = read.Where(request => request.Failed || request.Duration >= p95).Take(maxPoints).ToList();
        var rest = read.Where(request => !request.Failed && request.Duration < p95).ToList();
        var room = Math.Min(maxPoints - notable.Count, rest.Count);
        var sample = room <= 0
            ? []
            : Enumerable.Range(0, room).Select(index => rest[(int)((long)index * rest.Count / room)]);

        return new RequestPointsResponse(
            [
                .. notable.Concat(sample)
                    .OrderBy(request => request.Start)
                    .Select(request => new RequestPointResponse(
                        request.TraceId,
                        request.SpanId,
                        request.Start,
                        request.Duration.TotalMilliseconds,
                        request.Failed)),
            ],
            read.Count,
            MaxRead,
            p95.TotalMilliseconds,
            read.Count(request => request.Failed),
            read.Count(request => !request.Failed && request.Duration >= p95));
    }

    /// <summary>The rows of the table, in the order asked for, before their calls are read.</summary>
    /// <param name="read">The requests read, newest first.</param>
    /// <param name="order"><see cref="RouteRequestOrder.Slowest"/> or <see cref="RouteRequestOrder.Newest"/>.</param>
    /// <param name="limit">The most rows.</param>
    /// <returns>The rows.</returns>
    public static List<RouteRequest> Pick(IReadOnlyList<RouteRequest> read, string order, int limit)
    {
        ArgumentNullException.ThrowIfNull(read);

        var ordered = order == RouteRequestOrder.Newest
            ? read.OrderByDescending(request => request.Start)
            : read.OrderByDescending(request => request.Duration).ThenByDescending(request => request.Start);

        return [.. ordered.ThenBy(request => request.SpanId, StringComparer.Ordinal).Take(limit)];
    }

    /// <summary>The table: each row with its span count and the target it waited on longest.</summary>
    /// <param name="read">How many requests were read.</param>
    /// <param name="order">The order the rows are in.</param>
    /// <param name="rows">The rows, from <see cref="Pick"/>.</param>
    /// <param name="calls">The rows' calls, already masked (<see cref="Hide"/>).</param>
    /// <param name="spans">The span count per trace ID.</param>
    /// <returns>The table.</returns>
    public static RouteRequestsResponse Requests(
        int read,
        string order,
        IReadOnlyList<RouteRequest> rows,
        IReadOnlyList<RequestCall> calls,
        IReadOnlyDictionary<string, int> spans)
    {
        ArgumentNullException.ThrowIfNull(rows);
        ArgumentNullException.ThrowIfNull(calls);
        ArgumentNullException.ThrowIfNull(spans);

        var longest = calls
            .GroupBy(call => call.SpanId, StringComparer.Ordinal)
            .ToDictionary(
                group => group.Key,
                group => group.OrderByDescending(call => call.Duration).ThenBy(call => call.Target).First(),
                StringComparer.Ordinal);

        return new RouteRequestsResponse(
            read,
            MaxRead,
            order,
            [
                .. rows.Select(request => new RouteRequestResponse(
                    request.TraceId,
                    request.SpanId,
                    request.Start,
                    request.Duration.TotalMilliseconds,
                    request.Failed,
                    request.StatusCode,
                    request.Instance,
                    request.Environment,
                    spans.TryGetValue(request.TraceId, out var count) ? count : null,
                    longest.TryGetValue(request.SpanId, out var call)
                        ? new RequestWaitResponse(
                            Kind(call),
                            call.Target,
                            call.Service,
                            call.Calls,
                            call.Duration.TotalMilliseconds)
                        : null)),
            ]);
    }

    /// <summary>
    /// Works out where a request's time goes: per target, and in the service's own code outside its calls, as an
    /// average over every request read, now and in the period before.
    /// </summary>
    /// <param name="now">The window's requests.</param>
    /// <param name="nowCalls">Their calls, already masked.</param>
    /// <param name="before">The period before's requests.</param>
    /// <param name="beforeCalls">Their calls, already masked.</param>
    /// <param name="maxParts">
    /// The parts listed one by one, <see cref="MaxParts"/> by default; the rest fold into <c>others</c>.
    /// </param>
    /// <returns>The parts, the most time per request first.</returns>
    public static RouteTimeResponse Time(
        IReadOnlyList<RouteRequest> now,
        IReadOnlyList<RequestCall> nowCalls,
        IReadOnlyList<RouteRequest> before,
        IReadOnlyList<RequestCall> beforeCalls,
        int maxParts = MaxParts)
    {
        ArgumentNullException.ThrowIfNull(now);
        ArgumentNullException.ThrowIfNull(before);

        var current = Parts(now, nowCalls);
        var usual = Parts(before, beforeCalls)
            .ToDictionary(part => (part.Kind, part.Target, part.Service));
        var merged = current
            .Select(part => part with
            {
                UsualMsPerRequest = before.Count == 0
                    ? null
                    : usual.TryGetValue((part.Kind, part.Target, part.Service), out var then)
                        ? then.MsPerRequest
                        : 0,
            })
            .OrderByDescending(part => part.MsPerRequest)
            .ThenBy(part => part.Target, StringComparer.Ordinal)
            .ToList();
        var listed = merged.Take(maxParts).ToList();
        var folded = merged.Skip(maxParts).ToList();

        if (folded.Count > 0)
        {
            listed.Add(new TimePartResponse(
                "others",
                "",
                null,
                folded.Sum(part => part.CallsPerRequest),
                folded.Sum(part => part.MsPerRequest),
                before.Count == 0 ? null : folded.Sum(part => part.UsualMsPerRequest ?? 0),
                folded.Max(part => part.MostPerRequest),
                folded.Any(part => part.NPlusOne),
                folded.Count));
        }

        return new RouteTimeResponse(
            now.Count,
            before.Count,
            MaxTimeRequests,
            now.Count == 0 ? null : now.Average(request => request.Duration.TotalMilliseconds),
            before.Count == 0 ? null : before.Average(request => request.Duration.TotalMilliseconds),
            listed);
    }

    /// <summary>
    /// Masks the statements of database calls for a person whose teams hide SQL text (ADR 0047), unless every call
    /// carried <c>db.query.summary</c>, which names no text.
    /// </summary>
    /// <param name="calls">The calls.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The calls as the person may see them.</returns>
    public static IReadOnlyList<RequestCall> Hide(IReadOnlyList<RequestCall> calls, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(calls);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? calls
            :
            [
                .. calls.Select(call => call.Kind == RouteCallKind.Database && !call.Summarized
                    ? call with { Target = SensitiveData.Hidden }
                    : call),
            ];
    }

    // Each target's calls and time per request, and the time outside every call as the service's own code. Calls that
    // ran side by side can add up to more than the request took; its own time is then none.
    private static List<TimePartResponse> Parts(IReadOnlyList<RouteRequest> requests, IReadOnlyList<RequestCall> calls)
    {
        if (requests.Count == 0)
        {
            return [];
        }

        var count = (double)requests.Count;
        var called = calls
            .GroupBy(call => call.SpanId, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Sum(call => call.Duration.TotalMilliseconds));
        var own = requests.Sum(request =>
            Math.Max(0, request.Duration.TotalMilliseconds - called.GetValueOrDefault(request.SpanId)));

        var parts = calls
            .GroupBy(call => (Kind: Kind(call), call.Target, call.Service))
            .Select(group =>
            {
                var most = group.GroupBy(call => call.SpanId).Max(perRequest => perRequest.Sum(call => call.Calls));

                return new TimePartResponse(
                    group.Key.Kind,
                    group.Key.Target,
                    group.Key.Service,
                    group.Sum(call => call.Calls) / count,
                    group.Sum(call => call.Duration.TotalMilliseconds) / count,
                    null,
                    most,
                    group.Key.Kind == "database" && most >= _nPlusOne,
                    1)
                {
                    Summarized = group.Key.Kind == "database" && group.All(call => call.Summarized),
                };
            })
            .ToList();

        parts.Add(new TimePartResponse("own", "", null, 0, own / count, null, 0, false, 1));

        return parts;
    }

    private static string Kind(RequestCall call) => call.Kind == RouteCallKind.Database
        ? "database"
        : call.Service is null ? "host" : "service";
}
