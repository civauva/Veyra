using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Core.Traces;
using Veyra.Query.Routes.Api;

namespace Veyra.Query.Routes;

/// <summary>
/// A route's requests for its own page (ADR 0058): the dots of time against duration, the slowest or newest requests
/// with what each waited on, and where the time goes against the period before. They read the service's server
/// spans, whether or not a trace starts with them, newest first and bounded.
/// </summary>
[ApiController]
[Route("api/v1/traces/requests")]
[Authorize(Policy = AreaPolicies.TracesView)]
public sealed class RouteRequestsController : ControllerBase
{
    // As for the trace list: wider windows are slow on large installations and longer than traces are usually kept.
    private static readonly TimeSpan _maxWindow = TimeSpan.FromDays(31);

    private static readonly TimeSpan _defaultWindow = TimeSpan.FromHours(1);

    private const int _defaultLimit = 20;

    private const int _maxLimit = 200;

    private readonly RouteRequestBuilder _requests;

    private readonly TimeProvider _clock;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Query module builds it, so its builder can stay internal.</summary>
    /// <param name="requests">Reads the requests.</param>
    /// <param name="clock">The clock for the default window.</param>
    /// <param name="access">The person's access, whose environments, blocks, and SQL text every answer keeps to.</param>
    internal RouteRequestsController(RouteRequestBuilder requests, TimeProvider clock, ICallerAccess access)
    {
        _requests = requests;
        _clock = clock;
        _access = access;
    }

    /// <summary>The route's slowest or newest requests, each with its span count and what it waited on longest.</summary>
    /// <param name="service">The service that received the requests; required.</param>
    /// <param name="route">Only this route template; every route when omitted.</param>
    /// <param name="method">Only this HTTP method; every method when omitted.</param>
    /// <param name="environment">Only this environment; every one the person sees when omitted.</param>
    /// <param name="from">The start of the window; an hour before its end when omitted.</param>
    /// <param name="to">The end of the window; now when omitted.</param>
    /// <param name="failed">Only failed requests.</param>
    /// <param name="minDurationMs">Only requests that took at least this long, as a band picked on the dots.</param>
    /// <param name="maxDurationMs">Only requests that took at most this long.</param>
    /// <param name="order"><c>slowest</c> (the default) or <c>newest</c>.</param>
    /// <param name="limit">The most rows, 1 to 200; 20 when omitted.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The requests.</returns>
    /// <response code="200">The requests.</response>
    /// <response code="400">No service, or a window, filter, order, or limit that is not valid.</response>
    [HttpGet]
    [ProducesResponseType<RouteRequestsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] string? service,
        [FromQuery] string? route,
        [FromQuery] string? method,
        [FromQuery] string? environment,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] bool? failed,
        [FromQuery] double? minDurationMs,
        [FromQuery] double? maxDurationMs,
        [FromQuery] string? order,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        if (!RouteRequestOrder.TryParse(order, out var sorted))
        {
            return Problem(title: "The order must be slowest or newest.", statusCode: StatusCodes.Status400BadRequest);
        }

        var size = limit ?? _defaultLimit;

        if (size is < 1 or > _maxLimit)
        {
            return Problem(
                title: $"The limit must be between 1 and {_maxLimit}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (TryBuildQuery(service, route, method, environment, from, to, failed, minDurationMs, maxDurationMs, out var query)
            is { } error)
        {
            return error;
        }

        return Ok(await _requests.RequestsAsync(query!, sorted, size, _access.Current, cancellationToken));
    }

    /// <summary>
    /// The route's requests as dots of time against duration: every failed and slow one of the newest 20,000, and an
    /// even sample of the rest, at most 1,500.
    /// </summary>
    /// <param name="service">The service that received the requests; required.</param>
    /// <param name="route">Only this route template; every route when omitted.</param>
    /// <param name="method">Only this HTTP method; every method when omitted.</param>
    /// <param name="environment">Only this environment; every one the person sees when omitted.</param>
    /// <param name="from">The start of the window; an hour before its end when omitted.</param>
    /// <param name="to">The end of the window; now when omitted.</param>
    /// <param name="failed">Only failed requests.</param>
    /// <param name="minDurationMs">Only requests that took at least this long.</param>
    /// <param name="maxDurationMs">Only requests that took at most this long.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The dots.</returns>
    /// <response code="200">The dots.</response>
    /// <response code="400">No service, or a window or filter that is not valid.</response>
    [HttpGet("points")]
    [ProducesResponseType<RequestPointsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> PointsAsync(
        [FromQuery] string? service,
        [FromQuery] string? route,
        [FromQuery] string? method,
        [FromQuery] string? environment,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] bool? failed,
        [FromQuery] double? minDurationMs,
        [FromQuery] double? maxDurationMs,
        CancellationToken cancellationToken)
    {
        if (TryBuildQuery(service, route, method, environment, from, to, failed, minDurationMs, maxDurationMs, out var query)
            is { } error)
        {
            return error;
        }

        return Ok(await _requests.PointsAsync(query!, cancellationToken));
    }

    /// <summary>
    /// Where the route's time goes: a request's average time per dependency and in the service's own code, from the
    /// newest 2,000 requests of the window and of the equally long period before.
    /// </summary>
    /// <param name="service">The service that received the requests; required.</param>
    /// <param name="route">Only this route template; every route when omitted.</param>
    /// <param name="method">Only this HTTP method; every method when omitted.</param>
    /// <param name="environment">Only this environment; every one the person sees when omitted.</param>
    /// <param name="from">The start of the window; an hour before its end when omitted.</param>
    /// <param name="to">The end of the window; now when omitted.</param>
    /// <param name="parts">
    /// <c>all</c> to list every part one by one, up to 50, as "Everything else" opens its targets; six, the rest folded
    /// into <c>others</c>, when omitted.
    /// </param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The parts.</returns>
    /// <response code="200">The parts.</response>
    /// <response code="400">No service, or a window that is not valid.</response>
    [HttpGet("time")]
    [ProducesResponseType<RouteTimeResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> TimeAsync(
        [FromQuery] string? service,
        [FromQuery] string? route,
        [FromQuery] string? method,
        [FromQuery] string? environment,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? parts,
        CancellationToken cancellationToken)
    {
        if (TryBuildQuery(service, route, method, environment, from, to, null, null, null, out var query) is { } error)
        {
            return error;
        }

        if (parts is not null && parts != "all")
        {
            return Problem(title: "parts is all, or left out.", statusCode: StatusCodes.Status400BadRequest);
        }

        var listed = parts is null ? RouteRequestsView.MaxParts : RouteRequestsView.MostParts;

        return Ok(await _requests.TimeAsync(query!, _access.Current, listed, cancellationToken));
    }

    private ObjectResult? TryBuildQuery(
        string? service,
        string? route,
        string? method,
        string? environment,
        DateTimeOffset? from,
        DateTimeOffset? to,
        bool? failed,
        double? minDurationMs,
        double? maxDurationMs,
        out RouteRequestQuery? query)
    {
        query = null;

        if (string.IsNullOrWhiteSpace(service))
        {
            return Problem(title: "Name the service.", statusCode: StatusCodes.Status400BadRequest);
        }

        var end = to ?? _clock.GetUtcNow();
        var start = from ?? end - _defaultWindow;

        if (start >= end || end - start > _maxWindow)
        {
            return Problem(
                title: $"The time window must be positive and at most {_maxWindow.TotalDays} days.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (!RouteDurations.IsValid(minDurationMs) || !RouteDurations.IsValid(maxDurationMs))
        {
            return Problem(title: RouteDurations.Refusal, statusCode: StatusCodes.Status400BadRequest);
        }

        var scope = _access.Current.Scope;

        query = new RouteRequestQuery(
            start,
            end,
            service,
            string.IsNullOrEmpty(route) ? null : route,
            string.IsNullOrEmpty(method) ? null : method,
            scope.Narrow(environment),
            scope.Blocks,
            failed == true,
            minDurationMs is { } min ? TimeSpan.FromMilliseconds(min) : null,
            maxDurationMs is { } max ? TimeSpan.FromMilliseconds(max) : null);

        return null;
    }
}
