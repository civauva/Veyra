using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Metrics;
using Veyra.Query.Routes.Api;

namespace Veyra.Query.Routes;

/// <summary>
/// A service's routes as the instruments of ADR 0058 draw them: the latency heat map, the Routes table sorted on the
/// server, and one route's figures. Every action reads the stored request duration histograms (ADR 0010) and takes
/// the window as <c>range</c>, or <c>from</c> and <c>to</c> (ADR 0022), and <c>steps</c>, the most steps the chart
/// has room for.
/// </summary>
[ApiController]
[Route("api/v1/metrics/services/{service}")]
[Authorize(Policy = AreaPolicies.MetricsView)]
public sealed class ServiceRoutesController : ControllerBase
{
    private readonly RouteViewBuilder _routes;

    private readonly TimeProvider _clock;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Query module builds it, so its builder can stay internal.</summary>
    /// <param name="routes">Builds the route instruments.</param>
    /// <param name="clock">The clock that decides what now is, for a period that ends now.</param>
    /// <param name="access">The person's access, whose environments and blocks every answer keeps to (ADR 0047).</param>
    internal ServiceRoutesController(RouteViewBuilder routes, TimeProvider clock, ICallerAccess access)
    {
        _routes = routes;
        _clock = clock;
        _access = access;
    }

    /// <summary>
    /// The service's request durations as a heat map: each step of the window against the duration buckets the SDK
    /// sent, with the requests in each cell.
    /// </summary>
    /// <param name="service">The service, from <c>service.name</c>.</param>
    /// <param name="environment">Only this environment; every one when omitted.</param>
    /// <param name="route">Only this route template, such as <c>/orders/{id}</c>; every route when omitted.</param>
    /// <param name="method">Only this HTTP method; every method when omitted.</param>
    /// <param name="range">The window, ending now.</param>
    /// <param name="from">The start of the window, in ISO 8601 UTC, instead of a range.</param>
    /// <param name="to">The end of the window, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="steps">The most columns, about one per pixel, clamped to 12 to 1,000; 180 when omitted.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The heat map.</returns>
    /// <response code="200">The heat map.</response>
    /// <response code="400">The window is not positive or longer than 31 days.</response>
    /// <response code="404">The service, or the route, sent no request durations within the window.</response>
    [HttpGet("latency-map")]
    [ProducesResponseType<LatencyMapResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> LatencyMapAsync(
        string service,
        [FromQuery] string? environment,
        [FromQuery] string? route,
        [FromQuery] string? method,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] int? steps,
        CancellationToken cancellationToken)
    {
        var span = new MetricSpan(range, from, to) { Steps = steps };

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        var map = await _routes.LatencyMapAsync(
            Selection(service, environment, route, method),
            span,
            _access.Current.Scope,
            cancellationToken);

        return map is null ? NotFound() : Ok(map);
    }

    /// <summary>
    /// Every route of the service with its requests, errors, percentiles, share of time, usual figures, and a
    /// sparkline, sorted on the server by any column.
    /// </summary>
    /// <param name="service">The service, from <c>service.name</c>.</param>
    /// <param name="environment">Only this environment; every one when omitted.</param>
    /// <param name="range">The window, ending now.</param>
    /// <param name="from">The start of the window, in ISO 8601 UTC, instead of a range.</param>
    /// <param name="to">The end of the window, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="steps">The most points of each sparkline, clamped to 12 to 1,000; 180 when omitted.</param>
    /// <param name="pickFrom">
    /// The start of a window picked on the heat map; the figures cover only the pick, the sparklines the whole window.
    /// </param>
    /// <param name="pickTo">The end of the pick; the window's end when omitted.</param>
    /// <param name="pickLowMs">
    /// The shortest duration of a heat map cell picked, in milliseconds: the figures count only the histogram buckets
    /// from here up. Every duration when omitted.
    /// </param>
    /// <param name="pickHighMs">The longest duration of the cell picked, in milliseconds; no upper bound when omitted.</param>
    /// <param name="sort">
    /// A column, with a minus in front for descending: <c>route</c>, <c>requests</c>, <c>errors</c>, <c>p50</c>,
    /// <c>p95</c>, <c>p99</c>, or <c>share</c>. <c>-p95</c>, the slowest first, when omitted.
    /// </param>
    /// <param name="simple"><c>true</c> for the Simple view, which keeps the first five rows (ADR 0058).</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The table.</returns>
    /// <response code="200">The table.</response>
    /// <response code="400">The window, the pick, or the sort is not valid.</response>
    /// <response code="404">The service sent no request durations within the window or the period before it.</response>
    [HttpGet("routes")]
    [ProducesResponseType<RouteTableResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RoutesAsync(
        string service,
        [FromQuery] string? environment,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] int? steps,
        [FromQuery] DateTimeOffset? pickFrom,
        [FromQuery] DateTimeOffset? pickTo,
        [FromQuery] double? pickLowMs,
        [FromQuery] double? pickHighMs,
        [FromQuery] string? sort,
        [FromQuery] bool simple,
        CancellationToken cancellationToken)
    {
        var span = new MetricSpan(range, from, to) { Steps = steps };

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        if (!RouteSort.TryParse(sort, out var order))
        {
            return Problem(
                title: "The sort must be a column (route, requests, errors, p50, p95, p99, share), with a minus in "
                    + "front for descending.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (!RouteDurations.IsValid(pickLowMs) || !RouteDurations.IsValid(pickHighMs))
        {
            return Problem(title: RouteDurations.Refusal, statusCode: StatusCodes.Status400BadRequest);
        }

        RoutePick? pick = null;

        if (pickFrom is not null || pickTo is not null || pickLowMs is not null || pickHighMs is not null)
        {
            var resolved = span.Resolve(_clock.GetUtcNow())!;
            pick = new RoutePick(pickFrom ?? resolved.From, pickTo ?? resolved.To, pickLowMs, pickHighMs);

            if (pick.From >= pick.To)
            {
                return Problem(
                    title: "The pick must start before it ends.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            if (pickLowMs >= pickHighMs)
            {
                return Problem(
                    title: "The pick's shortest duration must be below its longest.",
                    statusCode: StatusCodes.Status400BadRequest);
            }
        }

        var table = await _routes.TableAsync(
            Selection(service, environment, null, null),
            span,
            pick,
            order!,
            simple,
            _access.Current.Scope,
            cancellationToken);

        return table is null ? NotFound() : Ok(table);
    }

    /// <summary>One route's figures against the period before, and its latency and requests per step.</summary>
    /// <param name="service">The service, from <c>service.name</c>.</param>
    /// <param name="route">The route template, such as <c>/orders/{id}</c>, or <c>(none)</c>.</param>
    /// <param name="method">The HTTP method; every method of the route when omitted.</param>
    /// <param name="environment">Only this environment; every one when omitted.</param>
    /// <param name="range">The window, ending now.</param>
    /// <param name="from">The start of the window, in ISO 8601 UTC, instead of a range.</param>
    /// <param name="to">The end of the window, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="steps">The most points of each line, clamped to 12 to 1,000; 180 when omitted.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The route's figures.</returns>
    /// <response code="200">The route's figures.</response>
    /// <response code="400">No route was given, or the window is not valid.</response>
    /// <response code="404">The route sent no request durations within the window or the period before it.</response>
    [HttpGet("route")]
    [ProducesResponseType<RouteFiguresResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RouteAsync(
        string service,
        [FromQuery] string? route,
        [FromQuery] string? method,
        [FromQuery] string? environment,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] int? steps,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(route))
        {
            return Problem(title: "Give the route.", statusCode: StatusCodes.Status400BadRequest);
        }

        var span = new MetricSpan(range, from, to) { Steps = steps };

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        var figures = await _routes.RouteAsync(
            Selection(service, environment, route, method),
            span,
            _access.Current.Scope,
            cancellationToken);

        return figures is null ? NotFound() : Ok(figures);
    }

    private static RouteSelection Selection(string service, string? environment, string? route, string? method) => new(
        service,
        string.IsNullOrEmpty(environment) ? null : environment,
        string.IsNullOrEmpty(route) ? null : route,
        string.IsNullOrEmpty(method) ? null : method);
}
