using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;

namespace Veyra.Query.Home;

/// <summary>
/// Serves the home snapshot that every home dashboard draws (ADR 0007). The frontend polls it every 15 seconds; the
/// snapshot of an environment is built once every 5 seconds and shared by everyone who asks (ADR 0015).
/// </summary>
[ApiController]
[Route("api/v1/home")]
[Authorize]
public sealed class HomeController : ControllerBase
{
    private readonly SharedHomeSnapshots _homes;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Query module builds it, so its snapshots can stay internal.</summary>
    /// <param name="homes">The shared snapshots.</param>
    /// <param name="access">The person's access, whose environments the snapshot keeps to (ADR 0047).</param>
    internal HomeController(SharedHomeSnapshots homes, ICallerAccess access)
    {
        _homes = homes;
        _access = access;
    }

    /// <summary>Returns the home snapshot of one environment, or of all environments together.</summary>
    /// <param name="environment">
    /// The environment to show, for example <c>production</c>. Leave it out for all the environments the person sees,
    /// including records that name none when they see every environment.
    /// </param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The snapshot.</returns>
    /// <response code="200">The snapshot.</response>
    [HttpGet]
    [Authorize(Policy = AreaPolicies.OverviewView)]
    [ProducesResponseType<HomeResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAsync([FromQuery] string? environment, CancellationToken cancellationToken)
    {
        var chosen = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();

        return Ok(await _homes.GetAsync(chosen, _access.Current.Scope, cancellationToken));
    }

    /// <summary>
    /// Lists the environments for the switcher, with the choice of every environment together, as its find box asks
    /// (VEY-67).
    /// </summary>
    /// <param name="search">Text a name must hold, in any case; every environment when omitted.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The lines of the list.</returns>
    /// <response code="200">The list.</response>
    [HttpGet("environments")]
    [ProducesResponseType<EnvironmentChoicesResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> EnvironmentsAsync([FromQuery] string? search, CancellationToken cancellationToken)
    {
        // Only the environments the person sees are offered (ADR 0047).
        var home = await _homes.GetAsync(null, _access.Current.Scope, cancellationToken);

        return Ok(EnvironmentChoices.Build(home.Environments, search));
    }
}
