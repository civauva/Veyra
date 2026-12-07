using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Logs.Lines.Api;

namespace Veyra.Query.Logs.Lines;

/// <summary>
/// Explains one opened log line beyond what it carries (ADR 0062). Explore asks when a line is opened; the line itself
/// comes with the page of lines.
/// </summary>
[ApiController]
[Route("api/v1/logs/line")]
[Authorize(Policy = AreaPolicies.LogsView)]
public sealed class LogLineController : ControllerBase
{
    private readonly LineInsightBuilder _builder;
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. MVC calls it for every request.</summary>
    /// <param name="builder">Reads the diagnosis, the deadlock, and the history.</param>
    /// <param name="access">The person's access, whose scope the line must be in (ADR 0047).</param>
    internal LogLineController(LineInsightBuilder builder, ICallerAccess access)
    {
        _builder = builder;
        _access = access;
    }

    /// <summary>
    /// Returns what Veyra knows about one log line: what its error means, and how often lines like it came.
    /// </summary>
    /// <param name="at">The line's time, as its page gave it, in ISO 8601.</param>
    /// <param name="id">The line's ID, as its page gave it.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>What is known; a part Veyra could not read is <see langword="null"/>.</returns>
    /// <response code="200">What is known.</response>
    /// <response code="404">There is no such line, or the person may not see it.</response>
    [HttpGet]
    [ProducesResponseType<LineInsightResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(
        [FromQuery] DateTimeOffset at,
        [FromQuery] long id,
        CancellationToken cancellationToken)
    {
        var insight = await _builder.BuildAsync(at, id, _access.Current, cancellationToken);

        return insight is null ? NotFound() : Ok(insight);
    }
}
