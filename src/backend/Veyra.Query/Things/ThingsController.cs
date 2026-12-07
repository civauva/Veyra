using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Resources;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Things;

/// <summary>
/// Things (ADR 0058): the services, database servers, hosts, containers, jobs, and checks the menu lists and each
/// thing's page shows. A thing is read under the area of its kind's list, so it is seen exactly when its list is:
/// Metrics for services, hosts, and containers; Databases for database servers; Jobs for jobs; Uptime for checks.
/// </summary>
[ApiController]
[Route("api/v1/things")]
[Authorize]
public sealed class ThingsController : ControllerBase
{
    private const int _defaultLimit = 50;

    private readonly ThingReader _reader;

    private readonly ICallerAccess _access;

    private readonly IOptionsMonitor<QueryOptions> _options;

    /// <summary>Creates the controller. The Query module builds it, so its reader can stay internal.</summary>
    /// <param name="reader">Reads things.</param>
    /// <param name="access">The person's access, whose areas and blocks every answer keeps to (ADR 0047).</param>
    /// <param name="options">The Query settings, for the largest page.</param>
    internal ThingsController(ThingReader reader, ICallerAccess access, IOptionsMonitor<QueryOptions> options)
    {
        _reader = reader;
        _access = access;
        _options = options;
    }

    /// <summary>
    /// One page of every thing the person sees, of every kind together, worst first: critical alerts, warnings, silent
    /// things, then the rest, by name within each. Each thing comes with its health, its open alerts, and the area its
    /// worst alert lights; each kind is counted under the other filters, null for a kind whose area the person may
    /// not view.
    /// </summary>
    /// <param name="environment">The environment; every one the person sees when omitted.</param>
    /// <param name="kind">
    /// <c>service</c>, <c>database</c>, <c>host</c>, <c>container</c>, <c>job</c>, or <c>check</c>; repeat it or
    /// separate with commas for several. Every kind when omitted.
    /// </param>
    /// <param name="health">
    /// <c>ok</c>, <c>warning</c>, <c>critical</c>, or <c>silent</c>; repeat it or separate with commas for several.
    /// Every thing when omitted.
    /// </param>
    /// <param name="search">Text the name must hold, in any case.</param>
    /// <param name="cursor">The <c>next</c> of the previous page, with the same filters.</param>
    /// <param name="limit">The most things on the page, 1 to <c>Veyra:Query:MaxPageSize</c>; 50 by default.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The page.</returns>
    /// <response code="200">The page, possibly empty.</response>
    /// <response code="400">A parameter is not one the list knows, or the cursor is not one Veyra issued.</response>
    /// <response code="404">The person does not see the environment.</response>
    [HttpGet]
    [ProducesResponseType<ThingListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] string? environment,
        [FromQuery] string[]? kind,
        [FromQuery] string[]? health,
        [FromQuery] string? search,
        [FromQuery] string? cursor,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        var size = limit ?? _defaultLimit;
        var maxPageSize = _options.CurrentValue.MaxPageSize;

        if (size < 1 || size > maxPageSize)
        {
            return Problem(
                title: $"The limit must be between 1 and {maxPageSize}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var kinds = (kind ?? [])
            .SelectMany(value => value.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            .ToHashSet(StringComparer.Ordinal);

        if (!kinds.All(ThingKinds.IsKind))
        {
            return Problem(
                title: "The kind must be service, database, host, container, job, or check.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (ResourceHealthFilter.Parse(health) is not { } chips)
        {
            return Problem(
                title: "The health must be ok, warning, critical, or silent.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var page = await _reader.ListAsync(
            string.IsNullOrWhiteSpace(environment) ? null : environment.Trim(),
            string.IsNullOrWhiteSpace(search) ? null : search.Trim(),
            new ThingListFilter(kinds, chips),
            cursor,
            size,
            _access.Current,
            cancellationToken);

        return page is null
            ? Problem(
                title: "The cursor is not one Veyra gave; start from the first page.",
                statusCode: StatusCodes.Status400BadRequest)
            : Ok(page);
    }

    /// <summary>
    /// A thing's row and strip of areas: its health and its open alerts, and each area of its page with its health,
    /// <c>now</c> first and the rest worst first.
    /// </summary>
    /// <param name="kind"><c>service</c>, <c>database</c>, <c>host</c>, <c>container</c>, <c>job</c>, or <c>check</c>.</param>
    /// <param name="name">
    /// The name its page addresses it by: a service, host, or container name; a database server's engine and server,
    /// such as <c>microsoft.sql_server sql-01</c>; a job's ID from the Jobs list; a check's ID.
    /// </param>
    /// <param name="environment">
    /// The thing's environment. A service needs it unless the person sees every environment; a job's and a check's
    /// name holds it already.
    /// </param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The summary.</returns>
    /// <response code="200">The summary.</response>
    /// <response code="400">No name was given.</response>
    /// <response code="403">The person may not view the area of the kind's list.</response>
    /// <response code="404">
    /// The kind is not one, the person does not see the environment or the thing, or no such job or check exists.
    /// </response>
    [HttpGet("{kind}/summary")]
    [ProducesResponseType<ThingSummaryResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> SummaryAsync(
        string kind,
        [FromQuery] string? name,
        [FromQuery] string? environment,
        CancellationToken cancellationToken)
    {
        if (!ThingKinds.IsKind(kind))
        {
            return NoSuchThing();
        }

        if (!ThingAccess.Reads(_access.Current, kind))
        {
            return Forbid();
        }

        if (string.IsNullOrWhiteSpace(name))
        {
            return Problem(title: "Name the thing.", statusCode: StatusCodes.Status400BadRequest);
        }

        var id = new ThingId(kind, environment?.Trim() ?? "", name.Trim());

        return await _reader.SummaryAsync(id, _access.Current.Scope, cancellationToken) is { } summary
            ? Ok(summary)
            : NoSuchThing();
    }

    /// <summary>
    /// How many things of each kind the person sees, for the menu's Inventory: each its list's total without filters,
    /// null for a kind whose area the person may not view.
    /// </summary>
    /// <param name="environment">The environment; every one the person sees when omitted.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The counts.</returns>
    /// <response code="200">The counts.</response>
    /// <response code="404">The person does not see the environment.</response>
    [HttpGet("counts")]
    [ProducesResponseType<ThingCountsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ThingCountsResponse> CountsAsync(
        [FromQuery] string? environment,
        CancellationToken cancellationToken) =>
        await _reader.CountAsync(
            string.IsNullOrWhiteSpace(environment) ? null : environment.Trim(),
            _access.Current,
            cancellationToken);

    /// <summary>
    /// The health of some things, for the dots of the menu's pins, in the order asked. Things the person does not see,
    /// or whose area they may not view, are left out without a word, as are jobs and checks that no longer exist.
    /// </summary>
    /// <param name="id">
    /// A thing's ID, <c>kind:environment:name</c>, with the name as for the summary; repeat it for several, at most 20.
    /// </param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The states.</returns>
    /// <response code="200">The states, possibly fewer than asked.</response>
    /// <response code="400">No ID, more than 20, or one that is not a thing's.</response>
    [HttpGet("states")]
    [ProducesResponseType<IReadOnlyList<ThingStateResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> StatesAsync(
        [FromQuery] string[]? id,
        CancellationToken cancellationToken)
    {
        if (id is null || id.Length == 0 || id.Length > ThingReader.MaxStates)
        {
            return Problem(
                title: $"Name 1 to {ThingReader.MaxStates} things, each as id=kind:environment:name.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var things = new List<ThingId>();

        foreach (var one in id)
        {
            if (!ThingIds.TryParse(one, out var thing) || !ThingReader.IsWellFormed(thing))
            {
                return Problem(
                    title: "Each id must be a thing's ID, kind:environment:name, as its page names it.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            things.Add(thing);
        }

        return Ok(await _reader.StatesAsync(things, _access.Current, cancellationToken));
    }

    private ObjectResult NoSuchThing() =>
        Problem(title: "There is no such thing.", statusCode: StatusCodes.Status404NotFound);
}
