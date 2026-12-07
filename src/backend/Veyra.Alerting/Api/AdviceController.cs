using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Alerting.Advice;
using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Alerting.Api;

/// <summary>
/// The Advice list (VEY-208, ADR 0067): what could be better and where, from four sources in one read: advice alerts,
/// N+1 findings, a SQL Server's findings, and its tuning advice. Everyone signed in reads it; each source's rows need
/// the area it belongs to (ADR 0047), and only the blocks the person sees are listed.
/// </summary>
[ApiController]
[Route("api/v1/advice")]
[Authorize]
public sealed class AdviceController : ControllerBase
{
    /// <summary>The rows on a page when no limit is given.</summary>
    public const int DefaultLimit = 50;

    /// <summary>The most rows on a page.</summary>
    public const int MaxLimit = 200;

    private readonly AdviceReader _reader;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its reader can stay internal.</summary>
    /// <param name="reader">Reads the list.</param>
    /// <param name="access">The person's access, whose areas and blocks the list keeps to (ADR 0047).</param>
    internal AdviceController(AdviceReader reader, ICallerAccess access)
    {
        _reader = reader;
        _access = access;
    }

    /// <summary>
    /// One page of the Advice list, with every thing that has rows under the filters other than <c>thing</c>, and how
    /// many rows match every filter. Rows of a source whose area the person may not view, and rows on blocks they do
    /// not see, are left out; a statement's text is hidden when their teams hide SQL text.
    /// </summary>
    /// <param name="source">
    /// <c>Alert</c>, <c>NPlusOne</c>, <c>SqlServer</c>, or <c>Tuning</c>; repeat it or separate with commas for
    /// several.
    /// Every source when omitted.
    /// </param>
    /// <param name="kind">
    /// <c>service</c>, <c>host</c>, <c>database</c>, <c>container</c>, <c>check</c>, or <c>job</c>.
    /// </param>
    /// <param name="environment">An environment; every one the person sees when omitted.</param>
    /// <param name="thing">A thing's ID, <c>kind:environment:name</c>, as pins and pages name it.</param>
    /// <param name="sort">
    /// <c>impact</c> (the default): warnings before advice, then the largest impact, those without one after, then the
    /// newest. <c>newest</c>: the newest first.
    /// </param>
    /// <param name="cursor">The <c>nextCursor</c> of the previous page, with the same filters and sort.</param>
    /// <param name="limit">The most rows, 1 to 200; 50 by default.</param>
    /// <param name="cancellationToken">Cancels the read when the client goes away.</param>
    /// <returns>The page.</returns>
    /// <response code="200">The page, possibly empty.</response>
    /// <response code="400">
    /// A parameter is not one the list knows, or the cursor is not one Veyra gave for the sort.
    /// </response>
    /// <response code="404">The person does not see the environment.</response>
    /// <response code="503">The read took longer than its budget; try again.</response>
    [HttpGet]
    [ProducesResponseType<AdviceListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] string[]? source,
        [FromQuery] string? kind,
        [FromQuery] string? environment,
        [FromQuery] string? thing,
        [FromQuery] string? sort,
        [FromQuery] string? cursor,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        var sources = new HashSet<string>(StringComparer.Ordinal);

        // An empty "source=" binds as null; it asks for nothing, like a missing one.
        var words = (source ?? []).OfType<string>().SelectMany(value =>
            value.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));

        foreach (var word in words)
        {
            if (!AdviceSources.TryParse(word, out var parsed))
            {
                return Refuse("The source must be Alert, NPlusOne, SqlServer, or Tuning.");
            }

            sources.Add(parsed);
        }

        var kindName = string.IsNullOrWhiteSpace(kind) ? null : kind.Trim();

        if (kindName is not null && !ThingKinds.IsKind(kindName))
        {
            return Refuse("The kind must be service, host, database, container, check, or job.");
        }

        ThingId? named = null;

        if (!string.IsNullOrWhiteSpace(thing) && !ThingIds.TryParse(thing.Trim(), out named))
        {
            return Refuse("The thing must be a thing's ID, kind:environment:name, as its page names it.");
        }

        AdviceSort order;

        switch (sort?.Trim().ToLowerInvariant())
        {
            case null or "" or "impact":
                order = AdviceSort.Impact;
                break;
            case "newest":
                order = AdviceSort.Newest;
                break;
            default:
                return Refuse("The sort must be impact or newest.");
        }

        if (limit is < 1 or > MaxLimit)
        {
            return Refuse($"The limit must be between 1 and {MaxLimit}.");
        }

        AdviceCursor? after = null;

        if (cursor is not null && (!AdviceCursor.TryDecode(cursor, out after) || after!.Sort != order))
        {
            return Refuse("The cursor is not one Veyra gave for this sort; start from the first page.");
        }

        var requested = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();
        var access = _access.Current;

        if (requested is not null && !access.Scope.Allows([requested]))
        {
            // The scope filter answers this before the action; kept so the read never widens past the scope.
            return Problem(title: "Not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var query = new AdviceQuery(sources, kindName, requested, named, order, after, limit ?? DefaultLimit);

        try
        {
            var page = await _reader.ListAsync(query, access, cancellationToken);
            var checks = await _reader.ChecksAsync(
                page.Rows.Any(row => row.ThingKind == ThingKinds.Check)
                    || page.Things.Any(one => one.ThingKind == ThingKinds.Check),
                cancellationToken);

            return Ok(AdviceResponses.From(page, checks, access.ShowSqlText));
        }
        catch (TimeoutException)
        {
            return Problem(
                title: "The Advice list took too long to read; try again.",
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }
    }

    private ObjectResult Refuse(string title) => Problem(title: title, statusCode: StatusCodes.Status400BadRequest);
}
