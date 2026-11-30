using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;

namespace Veyra.Query.Flow;

/// <summary>
/// The Data flow screen (VEY-125, ADR 0045): how telemetry moves through Veyra now, from the senders through the
/// receiver's queues into PostgreSQL and on to the screens, alerts, and notifications, with Veyra's own background
/// work. Live figures from Veyra's memory, not a window of stored data.
/// </summary>
[ApiController]
[Route("api/v1/data-flow")]
[Authorize(Policy = AreaPolicies.DataFlowView)]
[Authorize(Policy = AreaPolicies.AdvancedView)]
public sealed class DataFlowController : ControllerBase
{
    private readonly DataFlowSources _sources;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Query module builds it, so its services can stay internal.</summary>
    /// <param name="sources">Where the figures come from.</param>
    /// <param name="access">The person's access, for whether they see every environment.</param>
    internal DataFlowController(DataFlowSources sources, ICallerAccess access)
    {
        _sources = sources;
        _access = access;
    }

    /// <summary>The flow as it is now.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The flow, or 403 for a person who does not see every environment.</returns>
    [HttpGet]
    [ProducesResponseType<DataFlowResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetAsync(CancellationToken cancellationToken)
    {
        // The flow is Veyra's own ingestion across every environment and cannot be split by one (ADR 0047).
        if (_access.Current.Scope.IsLimited)
        {
            return Problem(
                title: "The data flow covers every environment.",
                statusCode: StatusCodes.Status403Forbidden);
        }

        var sources = _sources;
        var snapshot = sources.Flow.Snapshot();

        return Ok(DataFlowBuilder.Build(
            snapshot,
            await sources.AgentReads.KeysAsync(cancellationToken),
            await sources.Agents.ListAsync(cancellationToken),
            await sources.Logs.GetUsageAsync(cancellationToken),
            await sources.Metrics.GetUsageAsync(snapshot.At, cancellationToken),
            await sources.Sizes.GetAsync(cancellationToken),
            await sources.Alerts.ListAsync(snapshot.At, cancellationToken),
            sources.Live.Listeners,
            sources.Work.List(),
            sources.Endpoints));
    }
}
