using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Metrics;
using Veyra.Query.Waits.Api;

namespace Veyra.Query.Waits;

/// <summary>
/// A SQL Server's waits by hour and the statements that waited in a pick of them, for the Advanced waits heat map
/// (ADR 0058, ADR 0020 area 3).
/// </summary>
[ApiController]
[Route("api/v1/metrics/databases/{engine}/{server}")]
[DatabaseServerScope]
[Authorize(Policy = AreaPolicies.DatabasesView)]
public sealed class DatabaseWaitsController : ControllerBase
{
    // A week of hours: the heat map's default.
    private const string _defaultRange = "7d";

    // A pick without a period is the last hour.
    private const string _defaultPick = "1h";

    private const int _defaultStatements = 20;

    private readonly WaitsViewBuilder _waits;

    private readonly TimeProvider _clock;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller.</summary>
    /// <param name="waits">Builds the waits.</param>
    /// <param name="clock">The clock that decides what now is, for a period that ends now.</param>
    /// <param name="access">The person's access, whose teams may hide SQL text (ADR 0047).</param>
    internal DatabaseWaitsController(WaitsViewBuilder waits, TimeProvider clock, ICallerAccess access)
    {
        _waits = waits;
        _clock = clock;
        _access = access;
    }

    /// <summary>The server's waits per step by wait type or category, the most waited first.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="range">The range, such as <c>7d</c>, ending now; a week when nothing is asked for.</param>
    /// <param name="from">The start of the window, in ISO 8601 UTC, instead of a range (ADR 0022).</param>
    /// <param name="to">The end of the window, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="steps">The most steps the heat map wants, clamped to 12–1,000; 180 when omitted.</param>
    /// <param name="group"><c>type</c> (default) for a row per wait type, or <c>category</c>.</param>
    /// <param name="system">Whether the idle waits of the server's background tasks are listed.</param>
    /// <param name="limit">The most rows, 1–100; 12 when omitted.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The waits.</returns>
    /// <response code="200">The waits.</response>
    /// <response code="400">The window, group, or limit is not valid.</response>
    /// <response code="404">The server reported no waits within the window.</response>
    [HttpGet("waits")]
    [ProducesResponseType<WaitsByHourResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> WaitsAsync(
        string engine,
        string server,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] int? steps,
        [FromQuery] string? group,
        [FromQuery] bool system,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        var span = new MetricSpan(range ?? _defaultRange, from, to) { Steps = steps };

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        group ??= WaitsView.ByType;

        if (group is not (WaitsView.ByType or WaitsView.ByCategory))
        {
            return Problem(
                title: "The group must be type or category.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (limit is < 1 or > WaitsView.MaxRows)
        {
            return Problem(
                title: $"The limit must be from 1 to {WaitsView.MaxRows}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var waits = await _waits.ByHourAsync(
            engine,
            server,
            span,
            group,
            system,
            limit ?? WaitsView.DefaultRows,
            cancellationToken);

        return waits is null ? NotFound() : Ok(waits);
    }

    /// <summary>
    /// The statements the live view saw waiting in a pick of the heat map: a period and, optionally, wait types.
    /// </summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="range">The range ending now, instead of a period; the last hour when nothing is asked for.</param>
    /// <param name="from">The start of the pick, in ISO 8601 UTC.</param>
    /// <param name="to">The end of the pick, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="type">The wait types picked, repeated; every type when omitted.</param>
    /// <param name="sort">
    /// The order: <c>waited</c>, <c>runs</c>, <c>average</c>, <c>longest</c>, <c>sessions</c>, or <c>plans</c>, with a
    /// minus in front for descending; <c>-waited</c> when omitted.
    /// </param>
    /// <param name="limit">The most statements, 1–100; 20 when omitted.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The statements.</returns>
    /// <response code="200">The statements.</response>
    /// <response code="400">The pick, sort, or limit is not valid.</response>
    [HttpGet("waits/statements")]
    [ProducesResponseType<WaitedStatementsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> StatementsAsync(
        string engine,
        string server,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string[]? type,
        [FromQuery] string? sort,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        var span = new MetricSpan(range ?? _defaultPick, from, to);

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        if (!WaitSort.TryParse(sort, out var order))
        {
            return Problem(
                title: "The sort must be a column (waited, runs, average, longest, sessions, plans), with a minus in "
                    + "front for descending.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (limit is < 1 or > WaitsView.MaxRows)
        {
            return Problem(
                title: $"The limit must be from 1 to {WaitsView.MaxRows}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var pick = span.Resolve(_clock.GetUtcNow())!;
        var types = type?.Where(one => !string.IsNullOrWhiteSpace(one)).Distinct(StringComparer.Ordinal).ToList();

        return Ok(await _waits.StatementsAsync(
            engine,
            server,
            pick.From,
            pick.To,
            types is { Count: > 0 } ? types : null,
            order!,
            limit ?? _defaultStatements,
            _access.Current,
            cancellationToken));
    }
}
