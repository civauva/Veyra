using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Overview.Headline.Api;

namespace Veyra.Query.Overview.Headline;

/// <summary>The opening of the Overview (ADR 0081): the verdict, the ring, the problems, the changes, Coming up.</summary>
[ApiController]
[Route("api/v1/overview/headline")]
[Authorize(Policy = AreaPolicies.OverviewView)]
public sealed class HeadlineController : ControllerBase
{
    private readonly HeadlineBuilder _builder;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller.</summary>
    /// <param name="builder">Builds the headline.</param>
    /// <param name="access">The person asking and what they may see.</param>
    internal HeadlineController(HeadlineBuilder builder, ICallerAccess access)
    {
        _builder = builder;
        _access = access;
    }

    /// <summary>The headline for the person asking.</summary>
    /// <param name="environment">The environment; every one the person sees when omitted.</param>
    /// <param name="since">
    /// The person's last look at the Overview, where the changes start; a day ago at most, and a day ago when omitted.
    /// </param>
    /// <param name="view"><c>simple</c> or <c>advanced</c>; Advanced adds the changes and more of what is coming.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The headline, or 400 for a view that is neither.</returns>
    [HttpGet]
    [ProducesResponseType<HeadlineResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> GetAsync(
        [FromQuery] string? environment,
        [FromQuery] DateTimeOffset? since,
        [FromQuery] string? view,
        CancellationToken cancellationToken)
    {
        if (view is not (null or "simple" or "advanced"))
        {
            return Problem(
                title: "The view must be simple or advanced.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var access = _access.Current;

        // A person kept to Simple never reads what only Advanced shows, whatever the address asks (ADR 0047).
        return Ok(await _builder.BuildAsync(
            environment,
            since,
            view == "advanced" && !access.SimpleOnly,
            access,
            cancellationToken));
    }
}
