using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Assistant;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Things;

namespace Veyra.Query.Assistant;

/// <summary>
/// The Assistant's read of what belongs with a thing (ADR 0070). Every module answers what it knows through
/// <see cref="IRelatedThings"/>; this merges the answers, each already kept to the person's rights.
/// </summary>
[ApiController]
[Route("api/v1/assistant")]
[Authorize]
public sealed class AssistantController : ControllerBase
{
    /// <summary>The most links sent: enough to choose from, few enough to read.</summary>
    public const int MaxLinks = 8;

    private readonly IEnumerable<IRelatedThings> _sources;
    private readonly ThingReader _things;
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Query module builds it, so its reader can stay internal.</summary>
    /// <param name="sources">What each module knows belongs with a thing.</param>
    /// <param name="things">Reads things, to answer 404 for one the person does not see, as its page does.</param>
    /// <param name="access">The person's access (ADR 0047).</param>
    internal AssistantController(IEnumerable<IRelatedThings> sources, ThingReader things, ICallerAccess access)
    {
        _sources = sources;
        _things = things;
        _access = access;
    }

    /// <summary>
    /// The pages that belong with a thing, each with why, and who may act on each of its open alerts. Links the person
    /// may not open are not sent.
    /// </summary>
    /// <param name="thing">The thing's ID, <c>kind:environment:name</c>, as its page names it.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>At most eight links, the most relevant first, and the fixes.</returns>
    /// <response code="200">What belongs with the thing.</response>
    /// <response code="400">The ID is not a thing's.</response>
    /// <response code="403">The person may not view the area of the thing's kind.</response>
    /// <response code="404">The person does not see the thing, or no such job or check exists.</response>
    [HttpGet("related")]
    [ProducesResponseType<RelatedResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RelatedAsync([FromQuery] string? thing, CancellationToken cancellationToken)
    {
        if (!ThingIds.TryParse(thing, out var id))
        {
            return Problem(
                title: "Name the thing as kind:environment:name.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var access = _access.Current;

        if (!ThingAccess.Reads(access, id.Kind))
        {
            return Forbid();
        }

        if (await _things.SummaryAsync(id, access, cancellationToken) is null)
        {
            return NotFound();
        }

        var answers = await Task.WhenAll(
            _sources.Select(source => source.ReadAsync(id, access, cancellationToken)));

        return Ok(Merge(answers));
    }

    /// <summary>Merges the modules' answers: one link per page, the most relevant first, at most eight. Pure.</summary>
    /// <param name="answers">Each module's answer.</param>
    /// <returns>The response.</returns>
    internal static RelatedResponse Merge(IEnumerable<RelatedThings> answers)
    {
        ArgumentNullException.ThrowIfNull(answers);

        var all = answers.ToList();

        return new RelatedResponse(
            [
                .. all
                    .SelectMany(answer => answer.Links)
                    .OrderByDescending(link => link.Rank)
                    .DistinctBy(link => link.Href, StringComparer.Ordinal)
                    .Take(MaxLinks)
                    .Select(link => new RelatedLinkResponse(link.Label, link.Href, link.Why, link.Count, link.Needs)),
            ],
            [
                .. all
                    .SelectMany(answer => answer.Fixes)
                    .Select(fix => new RelatedFixResponse(
                        fix.Alert,
                        fix.Rule,
                        fix.Part,
                        fix.Title,
                        fix.Severity,
                        fix.MayAct,
                        fix.Who)),
            ]);
    }
}
