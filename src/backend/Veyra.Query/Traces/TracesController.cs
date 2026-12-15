using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Core.Alerts;
using Veyra.Core.LogQueries;
using Veyra.Core.Security;
using Veyra.Core.Traces;
using Veyra.Query.Explore;
using Veyra.Query.Explore.Api;
using Veyra.Query.Logs;
using Veyra.Query.Sensitive;
using Veyra.Query.Traces.Api;

namespace Veyra.Query.Traces;

/// <summary>
/// The trace list, its duration chart, the services and figures of a window, and single traces (ADR 0014, ADR 0029).
/// </summary>
/// <remarks>
/// Every request is bounded in time, so it reads only the days of its window. The list pages by keyset in either
/// order; the chart, the services, and the percentiles read at most the newest 20,000 traces; the figures count the
/// window's root spans from their indexes alone; a trace opened from a log record or the list carries the time it is
/// known from, so it is looked up in that day and its neighbours first.
/// </remarks>
[ApiController]
[Route("api/v1/traces")]
[Authorize(Policy = AreaPolicies.TracesView)]
public sealed class TracesController : ControllerBase
{
    // As for logs: wider windows are slow on large installations and longer than traces are usually kept.
    private static readonly TimeSpan _maxWindow = TimeSpan.FromDays(31);

    private static readonly TimeSpan _defaultWindow = TimeSpan.FromHours(1);

    private const int _defaultLimit = 50;

    // The most runs of a folded row in one page (VEY-166): enough to scroll through, small enough to answer at once.
    private const int _maxRuns = 200;

    // About one point per pixel of a wide chart; failed and slow traces are always among them.
    private const int _chartPoints = 1_500;

    private readonly ITraceSearch _search;
    private readonly QueryOptions _options;
    private readonly TimeProvider _clock;
    private readonly ICallerAccess _access;
    private readonly IClickTraceSearch _clicks;

    /// <summary>Creates the controller.</summary>
    /// <param name="search">Reads traces from storage.</param>
    /// <param name="options">The page size limit.</param>
    /// <param name="clock">The clock for the default window.</param>
    /// <param name="access">The person's access, whose environments every answer keeps to (ADR 0047).</param>
    /// <param name="clicks">Reads a browser app's newest click traces (ADR 0086).</param>
    public TracesController(
        ITraceSearch search,
        IOptionsMonitor<QueryOptions> options,
        TimeProvider clock,
        ICallerAccess access,
        IClickTraceSearch clicks)
    {
        ArgumentNullException.ThrowIfNull(options);

        _search = search;
        _options = options.CurrentValue;
        _clock = clock;
        _access = access;
        _clicks = clicks;
    }

    /// <summary>Lists traces by their root spans, in any column's order (VEY-165, ADR 0057).</summary>
    /// <param name="filters">The window and the filters.</param>
    /// <param name="slow">Only traces at least as slow as the 95th percentile of the window.</param>
    /// <param name="ok">
    /// Only traces that neither failed nor were slow: faster than the 95th percentile of the window (VEY-165).
    /// </param>
    /// <param name="order">
    /// A column, with a minus for descending: <c>start</c>, <c>duration</c>, <c>status</c>, <c>name</c>,
    /// <c>service</c>, or <c>spans</c>. <c>newest</c> (the default) is <c>-start</c>, and <c>worst</c>, failed traces
    /// first and then the slowest (ADR 0029), is <c>-status</c>.
    /// </param>
    /// <param name="limit">The page size; 50 when omitted.</param>
    /// <param name="cursor">The token from the previous page in the same order, or none for the first page.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page, or 400 when a filter is invalid.</returns>
    [HttpGet]
    [ProducesResponseType<TraceListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] TraceFilters filters,
        [FromQuery] bool? slow,
        [FromQuery] bool? ok,
        [FromQuery] string? order,
        [FromQuery] int? limit,
        [FromQuery] string? cursor,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filters);

        var pageSize = limit ?? _defaultLimit;

        if (pageSize < 1 || pageSize > _options.MaxPageSize)
        {
            return Problem(
                title: $"The limit must be between 1 and {_options.MaxPageSize}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (!TraceSort.TryParse(order, out var sort))
        {
            return Problem(
                title: "The order must be newest, worst, or a column (start, duration, status, name, service, spans), "
                    + "with a minus in front for descending.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        // A token holds the position in its own order, so one order's token never continues another.
        TraceListCursor? after = null;

        if (cursor is not null && !TraceListCursor.TryDecode(cursor, sort!, out after))
        {
            return Problem(title: "The cursor is not valid.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (ok == true && (slow == true || filters.Failed == true))
        {
            return Problem(
                title: "OK traces neither failed nor were slow, so ok cannot be asked with failed or slow.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (TryBuildQuery(filters, out var query) is { } error)
        {
            return error;
        }

        query = query! with { Limit = pageSize, After = after, Sort = sort };

        if (ok == true)
        {
            // Faster than the 95th percentile the chart draws, which is of every trace the filters keep, failed or not.
            var durations = await _search.DurationsAsync(query, 0, cancellationToken);

            if (durations.P95 is not { } p95)
            {
                return Ok(new TraceListResponse([], null));
            }

            var below = p95 - TimeSpan.FromMicroseconds(1);
            query = query with
            {
                NotFailed = true,
                MaxDuration = query.MaxDuration is { } max && max < below ? max : below,
            };
        }

        if (slow == true)
        {
            // Slow means as slow as the slowest 5% of the window; the same reading the chart draws its line from.
            var durations = await _search.DurationsAsync(query, 0, cancellationToken);

            if (durations.P95 is not { } p95)
            {
                return Ok(new TraceListResponse([], null));
            }

            query = query with { MinDuration = query.MinDuration is { } min && min > p95 ? min : p95 };
        }

        var page = await _search.ListAsync(query, cancellationToken);

        return Ok(new TraceListResponse(
            page.Items.Select(trace => ToItem(trace, _access.Current)).ToList(),
            page.Next?.Encode(),
            page.NewestRead));
    }

    /// <summary>
    /// The figures of the window under the list's filters (ADR 0029): traces, failed, slow, the median and 95th
    /// percentile, services, and the traces of the period before, all counted on the server.
    /// </summary>
    /// <param name="filters">The window and the filters.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The figures, or 400 when a filter is invalid.</returns>
    [HttpGet("summary")]
    [ProducesResponseType<TraceFiguresResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SummaryAsync(
        [FromQuery] TraceFilters filters,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filters);

        if (TryBuildQuery(filters, out var query) is { } error)
        {
            return error;
        }

        var figures = await _search.FiguresAsync(query!, cancellationToken);

        return Ok(new TraceFiguresResponse(
            figures.Traces,
            figures.Failed,
            figures.Slow,
            figures.P50?.TotalMilliseconds,
            figures.P95?.TotalMilliseconds,
            figures.Services,
            figures.PreviousTraces,
            figures.NewestRead));
    }

    /// <summary>
    /// Counts the traces of the window under the filters, for the Traces tab of Explore (ADR 0058): the figures' count,
    /// read the same way, within ADR 0057's bound.
    /// </summary>
    /// <param name="filters">The window and the filters, with Explore's query as <c>q</c>.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The count, or 400 when a filter is invalid or the query has a term traces cannot use.</returns>
    [HttpGet("count")]
    [ProducesResponseType<ExploreCountResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> CountAsync(
        [FromQuery] TraceFilters filters,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filters);

        if (TryBuildQuery(filters, out var query) is { } error)
        {
            return error;
        }

        var count = await _search.CountAsync(query!, cancellationToken);

        // Counted among the newest traces when a filter is by span count (ADR 0057) or by a value any span may carry
        // (ADR 0058), and the window held more.
        return Ok(new ExploreCountResponse(
            count.Traces,
            count.NewestRead is not null,
            query!.ReadsNewest ? TraceQuery.NewestRead : null));
    }

    /// <summary>The durations of the newest traces of the window, for the list's chart.</summary>
    /// <param name="filters">The window and the filters.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The points and the 95th percentile, or 400 when a filter is invalid.</returns>
    [HttpGet("durations")]
    [ProducesResponseType<TraceDurationsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> DurationsAsync(
        [FromQuery] TraceFilters filters,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filters);

        if (TryBuildQuery(filters, out var query) is { } error)
        {
            return error;
        }

        var durations = await _search.DurationsAsync(query!, _chartPoints, cancellationToken);

        return Ok(new TraceDurationsResponse(
            durations.Points
                .Select(point => new TraceDurationPointResponse(
                    point.TraceId,
                    point.Start,
                    point.Duration.TotalMilliseconds,
                    point.Failed))
                .ToList(),
            durations.Read,
            20_000,
            durations.P95?.TotalMilliseconds,
            durations.Failed,
            durations.Slow));
    }

    /// <summary>
    /// The services that received requests in the window, with their traces, 95th percentile, and failed traces, for
    /// the filter panel and the services table.
    /// </summary>
    /// <param name="filters">The window and the filters; a service filter is ignored.</param>
    /// <param name="order">
    /// <c>traces</c> (the default) for most traces first, or <c>slowest</c> for the highest 95th percentile first
    /// (ADR 0029); equal ones by name.
    /// </param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The services, or 400 when a filter is invalid.</returns>
    [HttpGet("services")]
    [ProducesResponseType<IReadOnlyList<TraceServiceResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ServicesAsync(
        [FromQuery] TraceFilters filters,
        [FromQuery] string? order,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filters);

        if (order is not (null or "traces" or "slowest"))
        {
            return Problem(
                title: "The order must be traces or slowest.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (TryBuildQuery(filters, out var query) is { } error)
        {
            return error;
        }

        IEnumerable<TraceServiceCount> services = await _search.ServicesAsync(query!, cancellationToken);

        // At most one row per service, so ordering them here costs nothing and keeps the store's single statement.
        if (order == "slowest")
        {
            services = services
                .OrderByDescending(service => service.P95)
                .ThenBy(service => service.Service, StringComparer.Ordinal);
        }

        return Ok(services
            .Select(service => new TraceServiceResponse(
                service.Service,
                service.Traces,
                service.P95.TotalMilliseconds,
                service.Failed))
            .ToList());
    }

    /// <summary>
    /// What one service's requests called, route by route (VEY-99, ADR 0035): the database statements and outgoing
    /// hosts of its newest traces in the window, with calls per request, durations, and the N+1s.
    /// </summary>
    /// <param name="filters">The window, exactly one service, and optionally its environment.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The routes, or 400 without exactly one service or with a query, which the routes would ignore.</returns>
    [HttpGet("routes")]
    [ProducesResponseType<RouteCallsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> RoutesAsync([FromQuery] TraceFilters filters, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filters);

        if (filters.Service is not { Length: 1 })
        {
            return Problem(title: "Name exactly one service.", statusCode: StatusCodes.Status400BadRequest);
        }

        // The routes are read by service and environment alone, so a query would be ignored: it is refused instead.
        if (!string.IsNullOrWhiteSpace(filters.Q))
        {
            return Problem(
                title: "The routes take no query: name the service and the environment.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (TryBuildQuery(filters, out var query) is { } error)
        {
            return error;
        }

        var calls = await _search.RouteCallsAsync(query!, RouteCallsView.MaxRequests, cancellationToken);

        return Ok(RouteCallsView.Build(TraceMasks.Hide(calls, _access.Current)));
    }

    /// <summary>
    /// A browser app's actions in the window (ADR 0086), each with where its time went at p50 and p95, from the app's
    /// newest 200 click traces.
    /// </summary>
    /// <param name="filters">The window, exactly one service (the browser app's), and optionally its environment.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The actions, or 400 without exactly one service or with a query.</returns>
    [HttpGet("actions")]
    [ProducesResponseType<ActionsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ActionsAsync([FromQuery] TraceFilters filters, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filters);

        if (filters.Service is not { Length: 1 })
        {
            return Problem(title: "Name exactly one service.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (!string.IsNullOrWhiteSpace(filters.Q))
        {
            return Problem(
                title: "The actions take no query: name the service and the environment.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (TryBuildQuery(filters, out var query) is { } error)
        {
            return error;
        }

        if (query is null)
        {
            return Ok(ActionsView.Build([], ActionsView.MaxTraces));
        }

        var scope = _access.Current.Scope;
        var spans = await _clicks.ClickTracesAsync(query, ActionsView.MaxTraces, cancellationToken);

        // The server's spans of a click count only for a person who sees that service (ADR 0047).
        if (scope.IsLimited)
        {
            spans = [.. spans.Where(span => Sees(scope, span))];
        }

        return Ok(ActionsView.Build(spans, ActionsView.MaxTraces));
    }

    /// <summary>Opens a trace with the spans that have arrived and the figures of all of them.</summary>
    /// <param name="traceId">The trace ID, 32 hex characters.</param>
    /// <param name="at">
    /// When the trace is known to have happened; its day and the days next to it are read first.
    /// </param>
    /// <param name="errorsOnly">
    /// Whether to list only the failed spans and every span above them (VEY-67); the figures stay those of every span.
    /// </param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The trace, 400 for a malformed ID, or 404 when no span of it is stored.</returns>
    [HttpGet("{traceId}")]
    [ProducesResponseType<TraceResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(
        string traceId,
        [FromQuery] DateTimeOffset? at,
        [FromQuery] bool errorsOnly,
        CancellationToken cancellationToken)
    {
        if (traceId is not { Length: 32 } || !traceId.All(char.IsAsciiHexDigit))
        {
            return Problem(
                title: "A trace ID is 32 hexadecimal characters.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var id = traceId.ToLowerInvariant();
        var scope = _access.Current.Scope;
        var spans = await _search.GetTraceAsync(id, at, cancellationToken);

        // Only the spans of the person's environments and blocks, as though the others were never stored (ADR 0047): a
        // span of a service they see, or from a host they see.
        if (scope.IsLimited)
        {
            spans = [.. spans.Where(span => Sees(scope, span))];
        }

        if (spans.Count == 0)
        {
            return Problem(
                title: "No span of this trace is stored. It may be older than the traces kept, or not sampled.",
                statusCode: StatusCodes.Status404NotFound);
        }

        return Ok(TraceMasks.Hide(TraceView.Build(id, spans, errorsOnly), spans, _access.Current));
    }

    /// <summary>
    /// One page of the runs a folded row of the trace stands for (VEY-166): the sibling spans alike that the trace
    /// answer counted into the row, read only when the row is opened.
    /// </summary>
    /// <param name="traceId">The trace ID, 32 hex characters.</param>
    /// <param name="spanId">Any run of the fold, usually the row's own span.</param>
    /// <param name="at">
    /// When the trace is known to have happened; its day and the days next to it are read first.
    /// </param>
    /// <param name="order"><c>start</c> (the default) or <c>slowest</c>.</param>
    /// <param name="offset">How many runs to pass over.</param>
    /// <param name="limit">The most runs to return, 1 to 200; 50 by default.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page, 400 for malformed input, or 404 when the trace or the span is not stored.</returns>
    [HttpGet("{traceId}/spans/{spanId}/runs")]
    [ProducesResponseType<SpanRunsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RunsAsync(
        string traceId,
        string spanId,
        [FromQuery] DateTimeOffset? at,
        [FromQuery] string? order,
        [FromQuery] int offset,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        if (traceId is not { Length: 32 } || !traceId.All(char.IsAsciiHexDigit)
            || spanId is not { Length: 16 } || !spanId.All(char.IsAsciiHexDigit))
        {
            return Problem(
                title: "A trace ID is 32 hexadecimal characters and a span ID 16.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (order is not (null or "start" or "slowest") || offset < 0 || limit is < 1 or > _maxRuns)
        {
            return Problem(
                title: $"The order is start or slowest, the offset 0 or more, and the limit 1 to {_maxRuns}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var scope = _access.Current.Scope;
        var spans = await _search.GetTraceAsync(traceId.ToLowerInvariant(), at, cancellationToken);

        if (scope.IsLimited)
        {
            spans = [.. spans.Where(span => Sees(scope, span))];
        }

        var page = TraceView.Runs(spans, spanId.ToLowerInvariant(), order == "slowest", offset, limit ?? 50);

        if (page is null)
        {
            return Problem(
                title: "No such span of this trace is stored.",
                statusCode: StatusCodes.Status404NotFound);
        }

        return Ok(page with { Runs = [.. page.Runs.Select(run => TraceMasks.Hide(run, _access.Current))] });
    }

    private ObjectResult? TryBuildQuery(TraceFilters filters, out TraceQuery? query)
    {
        query = null;

        var end = filters.To ?? _clock.GetUtcNow();
        var start = filters.From ?? end - _defaultWindow;

        if (start >= end || end - start > _maxWindow)
        {
            return Problem(
                title: $"The time window must be positive and at most {_maxWindow.TotalDays} days.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (filters.MinDurationMs is < 0 || filters.MaxDurationMs is < 0)
        {
            return Problem(title: "Durations cannot be negative.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (filters.MinSpans is < 1 || filters.MaxSpans is < 1 || filters.MinSpans > filters.MaxSpans)
        {
            return Problem(
                title: "Span counts must be at least 1, and the least at most the most.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (!TryParseAttributes(filters.Attribute, out var attributes))
        {
            return Problem(
                title: "Each attribute filter must be written key:value, with a non-empty key.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        // A filter on a request detail would tell what the hidden values hold (ADR 0047).
        if (SensitiveData.FilterProblem(
                (IEnumerable<string>?)attributes?.Keys ?? [],
                _access.Current.ShowSqlText,
                _access.Current.ShowRequestDetails) is { } sensitive)
        {
            return Problem(title: sensitive, statusCode: StatusCodes.Status400BadRequest);
        }

        // Explore's query (ADR 0058): a term traces cannot use, or one the person's teams hide, is refused with why.
        var parse = LogQueryParser.Parse(filters.Q);

        if (parse.Error is { } parseError)
        {
            return LogRequests.Problem(
                this,
                new LogFilterProblem(parseError.Message, parseError.Position, parseError.Expected));
        }

        if (ExploreTerms.Refusals(parse.Terms, ExploreSignal.Traces, _access.Current) is [var refusal, ..])
        {
            return Problem(title: refusal.Reason, statusCode: StatusCodes.Status400BadRequest);
        }

        var scope = _access.Current.Scope;

        query = TraceQueryTerms.Apply(
            new TraceQuery(
                start,
                end,
                filters.Service is { Length: > 0 } services ? services : null,
                filters.Environment is { Length: > 0 } environments ? environments : null,
                filters.Failed == true,
                filters.MinDurationMs is { } min ? TimeSpan.FromMilliseconds(min) : null,
                filters.MaxDurationMs is { } max ? TimeSpan.FromMilliseconds(max) : null,
                string.IsNullOrWhiteSpace(filters.Name) ? null : filters.Name,
                attributes,
                Blocks: scope.Blocks,
                MinSpans: filters.MinSpans,
                MaxSpans: filters.MaxSpans),
            parse.Terms);

        if (query.TraceId is { } traceId && (traceId.Length != 32 || !traceId.All(char.IsAsciiHexDigit)))
        {
            query = null;

            return Problem(
                title: "A trace ID is 32 hexadecimal characters.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        // Terms that exclude each other match no trace, and read none; otherwise an environment outside the person's
        // scope, as a parameter or an env: term, is not found (ADR 0047).
        if (TraceQueryTerms.MatchesNothing(query))
        {
            return null;
        }

        if (!scope.Allows(query.Environments))
        {
            query = null;

            return LogRequests.Problem(this, LogFilterProblem.OutOfScope);
        }

        query = query with { Environments = scope.Narrow(query.Environments) };

        return null;
    }

    // A span is seen with its service, or with the host it came from (ADR 0047).
    private static bool Sees(ReadScope scope, Span span) =>
        scope.SeesBlock(AlertBlockKind.Service, span.Environment, span.ServiceName)
        || (span.HostName is not null && scope.SeesBlock(AlertBlockKind.Host, span.Environment, span.HostName));

    // Splits at the first colon, so values may contain colons, as URLs and times do.
    private static bool TryParseAttributes(string[]? filters, out Dictionary<string, string>? attributes)
    {
        attributes = null;

        if (filters is not { Length: > 0 })
        {
            return true;
        }

        attributes = new Dictionary<string, string>(StringComparer.Ordinal);

        foreach (var filter in filters)
        {
            var separator = filter.IndexOf(':', StringComparison.Ordinal);

            if (separator < 1)
            {
                return false;
            }

            attributes[filter[..separator]] = filter[(separator + 1)..];
        }

        return true;
    }

    // A trace as the list shows it, with only the services the person sees in its cause and its shares, and its cause's
    // message masked when their teams hide message bodies (ADR 0047).
    private static TraceItemResponse ToItem(TraceSummary trace, CallerAccess access) =>
        ToItem(trace, access.Scope, access);

    private static TraceItemResponse ToItem(TraceSummary trace, ReadScope scope, CallerAccess access) => new(
        trace.TraceId,
        trace.RootSpanId,
        trace.Name,
        trace.ServiceName,
        trace.Environment,
        trace.Start,
        trace.Duration.TotalMilliseconds,
        trace.Failed,
        trace.Spans,
        trace.FailedSpans,
        trace.Cause is { } cause && scope.SeesBlock(AlertBlockKind.Service, trace.Environment, cause.Service)
            ? TraceMasks.Hide(cause, access)
            : null,
        [
            .. trace.Services
                .Where(share => scope.SeesBlock(AlertBlockKind.Service, trace.Environment, share.Service))
                .Select(share => new TraceShareResponse(share.Service, share.Spans)),
        ]);
}
