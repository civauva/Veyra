using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Agents.SqlServers;
using Veyra.Core.Security;

namespace Veyra.Agents.Api;

/// <summary>
/// Watches a SQL Server now (ADR 0085): its agent reads the live view every few seconds for a while, so its Live tab
/// shows what runs almost as it happens. Anyone who sees the server's Live tab sees the watch; starting and stopping it
/// need Edit on Databases. A server outside the person's scope answers 404, as one Veyra does not know.
/// </summary>
[ApiController]
[Route("api/v1/sql-servers/watch/{server}")]
[Authorize(Policy = AreaPolicies.DatabasesView)]
[AgentsErrors]
public sealed class SqlServerWatchController : ControllerBase
{
    private readonly SqlServerWatchService _watches;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Agents module builds it, so its services can stay internal.</summary>
    /// <param name="watches">Starts and stops watches.</param>
    /// <param name="access">The person's access, whose scope decides which servers they see (ADR 0047).</param>
    internal SqlServerWatchController(SqlServerWatchService watches, ICallerAccess access)
    {
        _watches = watches;
        _access = access;
    }

    /// <summary>Whether the server is watched now.</summary>
    /// <param name="server">The server's name, as its pages name it.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The watch.</returns>
    /// <response code="200">The server's watch.</response>
    /// <response code="404">No agent reads a server of that name the person sees.</response>
    [HttpGet]
    [ProducesResponseType<SqlServerWatchResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(string server, CancellationToken cancellationToken) =>
        Answer(await _watches.FindAsync(server, _access.Current.Scope, cancellationToken));

    /// <summary>
    /// Starts watching the server, or extends its watch to 10 minutes from now. The agent reads faster from its next
    /// poll, within 30 seconds.
    /// </summary>
    /// <param name="server">The server's name, as its pages name it.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The watch.</returns>
    /// <response code="200">The server is watched.</response>
    /// <response code="400">The server does not read Activity and blocking.</response>
    /// <response code="404">No agent reads a server of that name the person sees.</response>
    [Authorize(Policy = AreaPolicies.DatabasesEdit)]
    [HttpPost]
    [ProducesResponseType<SqlServerWatchResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> StartAsync(string server, CancellationToken cancellationToken) =>
        Answer(await _watches.StartAsync(server, _access.Current.Scope, User, cancellationToken));

    /// <summary>Stops watching the server at once. The agent reads at its usual interval from its next poll.</summary>
    /// <param name="server">The server's name, as its pages name it.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The server, no longer watched.</returns>
    /// <response code="200">The server is not watched.</response>
    /// <response code="404">No agent reads a server of that name the person sees.</response>
    [Authorize(Policy = AreaPolicies.DatabasesEdit)]
    [HttpDelete]
    [ProducesResponseType<SqlServerWatchResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> StopAsync(string server, CancellationToken cancellationToken) =>
        Answer(await _watches.StopAsync(server, _access.Current.Scope, User, cancellationToken));

    private IActionResult Answer(SqlServerWatchView? view) =>
        view is null ? NotFound() : Ok(ToResponse(view));

    private static SqlServerWatchResponse ToResponse(SqlServerWatchView view)
    {
        var available = SqlServerWatchService.ReadsLive(view.Server);

        return new SqlServerWatchResponse(
            Server: view.Server.Name,
            Available: available,
            Reason: available ? null : "Activity and blocking is switched off in the server's settings.",
            Watching: view.Watch is not null,
            StartedAt: view.Watch?.StartedAt,
            StartedBy: view.Watch?.StartedBy,
            Until: view.Watch?.Until,
            IntervalSeconds: SqlServerWatches.IntervalSeconds,
            LengthMinutes: (int)SqlServerWatches.Length.TotalMinutes);
    }
}
