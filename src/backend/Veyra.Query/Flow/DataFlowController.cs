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
[Authorize(Policy = VeyraPolicies.Viewer)]
public sealed class DataFlowController : ControllerBase
{
    private readonly DataFlowSources _sources;

    /// <summary>Creates the controller. The Query module builds it, so its services can stay internal.</summary>
    /// <param name="sources">Where the figures come from.</param>
    internal DataFlowController(DataFlowSources sources)
    {
        _sources = sources;
    }

    /// <summary>The flow as it is now.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The flow.</returns>
    [HttpGet]
    [ProducesResponseType<DataFlowResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAsync(CancellationToken cancellationToken)
    {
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
