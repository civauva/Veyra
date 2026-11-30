using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Metrics;
using Veyra.Query.Queries.Api;
using Veyra.Query.Sensitive;

namespace Veyra.Query.Queries;

/// <summary>A database server's statements and their plans (ADR 0020, area 4).</summary>
[ApiController]
[Route("api/v1/metrics/databases/{engine}/{server}")]
[DatabaseServerScope]
[Authorize(Policy = AreaPolicies.DatabasesView)]
public sealed class DatabaseQueriesController : ControllerBase
{
    private readonly QueriesViewBuilder _queries;

    private readonly TimeProvider _clock;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller.</summary>
    /// <param name="queries">Builds the Queries tab and statement pages.</param>
    /// <param name="clock">The clock that decides what now is, for a period that ends now.</param>
    /// <param name="access">The person's access, whose teams may hide SQL text (ADR 0047).</param>
    internal DatabaseQueriesController(QueriesViewBuilder queries, TimeProvider clock, ICallerAccess access)
    {
        _queries = queries;
        _clock = clock;
        _access = access;
    }

    /// <summary>The statements over the range, ranked on the server by the measure asked for (VEY-66).</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="range">The range, such as <c>6h</c>, ending now.</param>
    /// <param name="from">The start of the window, in ISO 8601 UTC, instead of a range (ADR 0022).</param>
    /// <param name="to">The end of the window, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="system">Whether the server's own statements are listed; left out when omitted.</param>
    /// <param name="sort">
    /// What the statements are ranked by: <c>totalTime</c> (the default), <c>cpu</c>, <c>reads</c>, <c>runs</c>, or
    /// <c>timePerRun</c>.
    /// </param>
    /// <param name="simple">
    /// Whether only the statements with a finding are listed, as the Simple view shows them (VEY-67), with the busiest
    /// statement named apart.
    /// </param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The Queries tab.</returns>
    /// <response code="200">The Queries tab.</response>
    /// <response code="400">The window is not positive or longer than 31 days.</response>
    [HttpGet("queries")]
    [ProducesResponseType<QueriesResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> QueriesAsync(
        string engine,
        string server,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] bool system,
        [FromQuery] QuerySort? sort,
        [FromQuery] bool simple,
        CancellationToken cancellationToken)
    {
        var span = new MetricSpan(range, from, to);

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        var queries = await _queries.ListAsync(
            engine,
            server,
            span,
            new QueryListing(system, sort ?? QuerySort.TotalTime, simple),
            cancellationToken);

        return Ok(DatabaseMasks.Hide(queries, _access.Current));
    }

    /// <summary>
    /// What to do first on the server (ADR 0044): the advice of its 30 busiest statements over the range, merged, index
    /// advice per table and keys and checked against the server's indexes, ranked by the time of the statements each
    /// fix helps.
    /// </summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="range">The range, such as <c>24h</c>, ending now.</param>
    /// <param name="from">The start of the window, in ISO 8601 UTC, instead of a range (ADR 0022).</param>
    /// <param name="to">The end of the window, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="simple">Whether to keep to the five fixes the Simple view shows; at most 20 otherwise.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The tuning list.</returns>
    /// <response code="200">The tuning list; empty when nothing needs a fix.</response>
    /// <response code="400">The window is not positive or longer than 31 days.</response>
    [HttpGet("tuning")]
    [ProducesResponseType<TuningResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> TuningAsync(
        string engine,
        string server,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] bool simple,
        CancellationToken cancellationToken)
    {
        var span = new MetricSpan(range, from, to);

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        return Ok(await _queries.TuningAsync(engine, server, span, simple, cancellationToken));
    }

    /// <summary>One statement's page.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="queryHash">The statement's query hash, such as <c>0x6ACBDEE9D5014909</c>.</param>
    /// <param name="range">The range, ending now.</param>
    /// <param name="from">The start of the window, in ISO 8601 UTC, instead of a range (ADR 0022).</param>
    /// <param name="to">The end of the window, in ISO 8601 UTC; now when omitted.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page; 404 when the statement did not run in the range.</returns>
    [HttpGet("queries/{queryHash}")]
    [ProducesResponseType<QueryResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> QueryAsync(
        string engine,
        string server,
        string queryHash,
        [FromQuery] string? range,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        var span = new MetricSpan(range, from, to);

        if (MetricSpans.Refuse(this, span, _clock) is { } refused)
        {
            return refused;
        }

        return await _queries.QueryAsync(engine, server, queryHash, span, cancellationToken) is { } page
            ? Ok(DatabaseMasks.Hide(page, _access.Current))
            : NotFound();
    }

    /// <summary>A captured plan as a <c>.sqlplan</c> file for SQL Server Management Studio.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="planHash">The plan hash.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>
    /// The file; 404 when Veyra holds no such plan, or when the person's teams hide SQL text, which a plan holds
    /// (ADR 0047).
    /// </returns>
    [HttpGet("plans/{planHash}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> PlanAsync(
        string engine,
        string server,
        string planHash,
        CancellationToken cancellationToken)
    {
        if (!_access.Current.ShowSqlText)
        {
            return NotFound();
        }

        return await _queries.PlanXmlAsync(engine, server, planHash, cancellationToken) is { } xml
            ? File(Encoding.UTF8.GetBytes(xml), "application/xml", $"{planHash}.sqlplan")
            : NotFound();
    }
}
