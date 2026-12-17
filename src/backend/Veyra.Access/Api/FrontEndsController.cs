using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Veyra.Access.Keys;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Access.Api;

/// <summary>
/// The front ends of the Front ends page in Inventory (ADR 0087): every browser app the person's teams see, with
/// whether it is connected. Admins add and change them through <c>api/v1/browser-apps</c>.
/// </summary>
[ApiController]
[Route("api/v1/front-ends")]
[Authorize(Policy = AreaPolicies.MetricsView)]
[AccessErrors]
public sealed class FrontEndsController : ControllerBase
{
    private readonly BrowserAppService _apps;

    private readonly IBrowserTraffic _traffic;

    private readonly ICallerAccess _access;

    internal FrontEndsController(BrowserAppService apps, IBrowserTraffic traffic, ICallerAccess access)
    {
        _apps = apps;
        _traffic = traffic;
        _access = access;
    }

    /// <summary>Lists the front ends the person sees, by service, then environment.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The front ends, with what each sent over the last hour and when it was last seen.</returns>
    [HttpGet]
    public async Task<IEnumerable<FrontEndResponse>> ListAsync(CancellationToken cancellationToken)
    {
        // A front end is the service it writes as: the person sees it when their teams see that service (ADR 0047).
        var scope = _access.Current.Scope;

        return (await _apps.ListAsync(cancellationToken))
            .Where(app => scope.SeesBlock(AlertBlockKind.Service, app.Environment, app.Service))
            .Select(app => new FrontEndResponse(
                app.Id,
                app.Name,
                app.Service,
                app.Environment,
                app.Origins,
                app.AllowLocalDevelopment,
                _traffic.LastHour(app.Id),
                _traffic.LastSeen(app.Id)));
    }
}
