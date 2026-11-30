using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Api;

/// <summary>
/// A service's stored N+1 findings (VEY-99, ADR 0039): each route and statement that one request ran ten times or
/// more, since when, and whether it is gone. Everyone signed in reads them.
/// </summary>
[ApiController]
[Route("api/v1/findings/n-plus-one")]
[Authorize(Policy = AreaPolicies.TracesView)]
public sealed class NPlusOneFindingsController : ControllerBase
{
    /// <summary>The window when none is given.</summary>
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromHours(24);

    private readonly NPlusOneFindingStore _findings;

    private readonly IOptionsMonitor<AlertingOptions> _options;

    private readonly TimeProvider _clock;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its store can stay internal.</summary>
    /// <param name="findings">The stored findings.</param>
    /// <param name="options">Whether findings are kept.</param>
    /// <param name="clock">The time now, for the default window.</param>
    /// <param name="access">The person's access, whose environments every answer keeps to (ADR 0047).</param>
    internal NPlusOneFindingsController(
        NPlusOneFindingStore findings,
        IOptionsMonitor<AlertingOptions> options,
        TimeProvider clock,
        ICallerAccess access)
    {
        _findings = findings;
        _options = options;
        _clock = clock;
        _access = access;
    }

    /// <summary>
    /// Lists one service's findings that a read found in a window: those still found first, then the newest.
    /// </summary>
    /// <param name="service">The service.</param>
    /// <param name="environment">One environment, or every one.</param>
    /// <param name="from">The start of the window; 24 hours before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="limit">The most findings, from 1 to 200; 50 by default.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The findings, or 400 when a parameter is invalid.</returns>
    [HttpGet]
    [ProducesResponseType<NPlusOneFindingListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] string? service,
        [FromQuery] string? environment,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(service))
        {
            return Problem(title: "Name the service.", statusCode: 400);
        }

        var end = to ?? _clock.GetUtcNow();
        var start = from ?? end - DefaultWindow;

        if (start >= end || end - start > NPlusOneFindingStore.Kept)
        {
            return Problem(title: "The window is from before to, at most 90 days.", statusCode: 400);
        }

        if (limit is < 1 or > 200)
        {
            return Problem(title: "The limit is from 1 to 200.", statusCode: 400);
        }

        var findings = await _findings.ListAsync(
            new NPlusOneFindingQuery(
                service.Trim(),
                _access.Current.Scope.Narrow(environment),
                start,
                end,
                limit ?? 50),
            cancellationToken);

        return Ok(new NPlusOneFindingListResponse(
            _options.CurrentValue.NPlusOne.Findings,
            findings
                // Only the findings of a service the person sees (ADR 0047).
                .Where(finding => _access.Current.Scope.SeesBlock(
                    AlertBlockKind.Service,
                    finding.Environment,
                    finding.Service))
                .Select(finding => NPlusOneFindingResponse.From(finding, _access.Current.ShowSqlText))
                .ToList()));
    }
}
