using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Incidents.Api;

namespace Veyra.Query.Incidents;

/// <summary>
/// Serves what surrounds an incident (ADR 0026): the path that failed, its exception, other signals, charts, logs,
/// and components; and its row and strip in the shape of a thing's page (ADR 0058). The incident itself is served by
/// the Alerting module at <c>/api/v1/incidents/{id}</c>.
/// </summary>
[ApiController]
[Route("api/v1/incidents")]
[Authorize(Policy = AreaPolicies.AlertsView)]
public sealed class IncidentContextController : ControllerBase
{
    private readonly IncidentContextBuilder _context;

    private readonly IncidentSummaryBuilder _summary;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Query module builds it, so its builders can stay internal.</summary>
    /// <param name="context">Gathers the context.</param>
    /// <param name="summary">Reads the row and the strip.</param>
    /// <param name="access">
    /// The person's access; a context outside their environments is not found (ADR 0047).
    /// </param>
    internal IncidentContextController(
        IncidentContextBuilder context,
        IncidentSummaryBuilder summary,
        ICallerAccess access)
    {
        _context = context;
        _summary = summary;
        _access = access;
    }

    /// <summary>
    /// Gathers what surrounds an incident over its window: from 30 minutes before it opened to 10 minutes after it
    /// resolved, or now.
    /// </summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The context.</returns>
    /// <response code="200">The context.</response>
    /// <response code="404">No incident has this ID.</response>
    [HttpGet("{id:guid}/context")]
    [ProducesResponseType<IncidentContextResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ContextAsync(Guid id, CancellationToken cancellationToken) =>
        await _context.BuildAsync(id, _access.Current, cancellationToken) is { } context
            ? Ok(context)
            : NotFound();

    /// <summary>
    /// An incident's row and strip (ADR 0058): its name, state, open alerts, and who acknowledged it, and the things in
    /// it, the likely cause first, each with the area of its page its alert is about and its state. The likely cause is
    /// the thing the most others depend on, by the hosts they run on and the calls they make; when none depends on
    /// another, the thing whose alert opened first.
    /// </summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The summary.</returns>
    /// <response code="200">The summary.</response>
    /// <response code="404">
    /// No incident has this ID, it is of an environment the person does not see, or none of its alerts is about a block
    /// they see.
    /// </response>
    [HttpGet("{id:guid}/summary")]
    [ProducesResponseType<IncidentSummaryResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> SummaryAsync(Guid id, CancellationToken cancellationToken) =>
        await _summary.BuildAsync(id, _access.Current, cancellationToken) is { } summary
            ? Ok(summary)
            : NotFound();
}
