using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.LogQueries;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Query.Logs;

/// <summary>
/// Event types (ADR 0060, section 6), as Seq lists them: the message templates log lines were written from, with how
/// many lines each had in a range and its trend, newest first or the most lines first. Read from the counts kept as
/// lines are written, so any range takes the same time. An Advanced part of Explore.
/// </summary>
[ApiController]
[Route("api/v1/logs/event-types")]
[Authorize(Policy = AreaPolicies.LogsView)]
[Authorize(Policy = AreaPolicies.AdvancedView)]
public sealed class LogEventTypesController : ControllerBase
{
    /// <summary>The most types one request lists.</summary>
    public const int MostTypes = 200;

    private static readonly TimeSpan _maxWindow = TimeSpan.FromDays(31);

    private static readonly TimeSpan _defaultWindow = TimeSpan.FromHours(24);

    private static readonly TimeSpan _hour = TimeSpan.FromHours(1);

    private readonly ILogEventTypes _types;
    private readonly TimeProvider _clock;
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller.</summary>
    /// <param name="types">Lists the types.</param>
    /// <param name="clock">The clock that ends a window without an end.</param>
    /// <param name="access">The person's scope and sensitive-data switches (ADR 0047).</param>
    public LogEventTypesController(ILogEventTypes types, TimeProvider clock, ICallerAccess access)
    {
        _types = types;
        _clock = clock;
        _access = access;
    }

    /// <summary>Lists the event types of a range with their lines and trend.</summary>
    /// <param name="from">Start of the time window, inclusive, in ISO 8601; read in whole hours.</param>
    /// <param name="to">End of the time window, exclusive, in ISO 8601. Defaults to now.</param>
    /// <param name="severity">Only lines at this level or above.</param>
    /// <param name="service">Only lines of these services.</param>
    /// <param name="environment">Only lines of these environments.</param>
    /// <param name="level">Only lines of these levels.</param>
    /// <param name="q">A query of service, environment, and level terms; the counts keep nothing else.</param>
    /// <param name="sort"><c>newest</c>, by first seen, the default; or <c>count</c>, the most lines first.</param>
    /// <param name="limit">How many types, 1 to 200; 50 by default.</param>
    /// <param name="cancellationToken">Cancels the read when the client goes away.</param>
    /// <returns>The types.</returns>
    /// <response code="200">The types.</response>
    /// <response code="400">
    /// The window, sort, or limit is not valid, the query does not parse, or it filters on more than service,
    /// environment, and level.
    /// </response>
    [HttpGet]
    [ProducesResponseType<LogEventTypesResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] LogSeverity? severity,
        [FromQuery] string[]? service,
        [FromQuery] string[]? environment,
        [FromQuery] LogSeverity[]? level,
        [FromQuery] string? q,
        [FromQuery] string? sort,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        var end = to ?? _clock.GetUtcNow();
        var start = from ?? end - _defaultWindow;
        var count = limit ?? 50;

        if (start >= end || end - start > _maxWindow || count is < 1 or > MostTypes
            || sort is not (null or "newest" or "count"))
        {
            return Problem(
                title: $"The window must be positive and at most {_maxWindow.TotalDays} days, sort newest or count, "
                    + $"and limit 1 to {MostTypes}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var filters = new LogFilterParameters(
            severity,
            service,
            null,
            null,
            null,
            environment,
            null,
            null,
            level,
            q,
            false);
        var access = _access.Current;

        if (LogRequests.TryBuild(filters, start, end, access, out var query) is { } problem)
        {
            return LogRequests.Problem(this, problem);
        }

        var list = await _types.ListAsync(
            new LogEventTypeRequest(query!, BucketSizeFor(end - start), sort != "count", count),
            cancellationToken);

        if (list is null)
        {
            return Problem(
                title: "Event types are counted by service, environment, and level. Leave out words and properties.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var size = BucketSizeFor(end - start);

        return Ok(new LogEventTypesResponse(
            [.. list.Items.Select(item => new LogEventTypeResponse(
                LogTemplate.Hex(item.Type),
                access.ShowLogBodies ? item.Template : null,
                item.FirstSeen,
                item.LastSeen,
                item.FirstSeen >= start,
                item.Records,
                item.Buckets))],
            list.More,
            list.Since,
            (int)size.TotalSeconds,
            list.BucketStarts));
    }

    /// <summary>
    /// About 24 buckets a window, each a whole number of hours, as the counts by type are kept per hour.
    /// </summary>
    /// <param name="window">The window.</param>
    /// <returns>The width.</returns>
    internal static TimeSpan BucketSizeFor(TimeSpan window) =>
        TimeSpan.FromHours(Math.Max(1, Math.Ceiling(window / _hour / 24)));
}
