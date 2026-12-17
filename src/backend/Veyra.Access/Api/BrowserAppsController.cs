using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Access.Keys;
using Veyra.Access.Sessions;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Access.Api;

/// <summary>
/// Manages the web apps that send from the browser, with their send keys, sites, and limits (ADR 0038). Admins only.
/// </summary>
[ApiController]
[Route("api/v1/browser-apps")]
[Authorize(Policy = AreaPolicies.SettingsView)]
[AccessErrors]
public sealed class BrowserAppsController : ControllerBase
{
    private readonly BrowserAppService _apps;

    private readonly IBrowserTraffic _traffic;

    internal BrowserAppsController(BrowserAppService apps, IBrowserTraffic traffic)
    {
        _apps = apps;
        _traffic = traffic;
    }

    /// <summary>Lists every browser app by service, then environment. Keys are never included.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The apps, with what each sent over the last hour.</returns>
    [HttpGet]
    public async Task<IEnumerable<BrowserAppResponse>> ListAsync(CancellationToken cancellationToken) =>
        (await _apps.ListAsync(cancellationToken)).Select(Describe);

    /// <summary>Adds a browser app. The response holds its send key, which is never shown again.</summary>
    /// <param name="request">The app's name, service, environment, sites, and limits.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The app with its key.</returns>
    /// <response code="201">The app was added. Copy the key now.</response>
    /// <response code="400">Something cannot be saved; the title says what.</response>
    /// <response code="409">An app for the same service and environment exists.</response>
    [Authorize(Policy = VeyraPolicies.Admin)]
    [HttpPost]
    [Consumes("application/json")]
    [ProducesResponseType<BrowserAppKeyResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateAsync(BrowserAppRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var created = await _apps.CreateAsync(Input(request), User.UserId(), cancellationToken);

        return Created(
            $"/api/v1/browser-apps/{created.App.Id}",
            new BrowserAppKeyResponse(Describe(created.App), created.Secret));
    }

    /// <summary>Changes a browser app's name, service, environment, sites, or limits. Its key stays.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="request">The app's new name, service, environment, sites, and limits.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The changed app.</returns>
    /// <response code="200">The app was changed.</response>
    /// <response code="404">No app has this ID.</response>
    [Authorize(Policy = VeyraPolicies.Admin)]
    [HttpPut("{id:guid}")]
    [Consumes("application/json")]
    [ProducesResponseType<BrowserAppResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> UpdateAsync(
        Guid id,
        BrowserAppRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var updated = await _apps.UpdateAsync(id, Input(request), User.UserId(), cancellationToken);

        return updated is null ? NotFound() : Ok(Describe(updated));
    }

    /// <summary>Gives a browser app a new send key. The old key stops at once.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The app with its new key, which is never shown again.</returns>
    /// <response code="200">The key was replaced. Copy the new key now.</response>
    /// <response code="404">No app has this ID.</response>
    [Authorize(Policy = VeyraPolicies.Admin)]
    [HttpPost("{id:guid}/key")]
    [ProducesResponseType<BrowserAppKeyResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ReplaceKeyAsync(Guid id, CancellationToken cancellationToken)
    {
        var replaced = await _apps.ReplaceKeyAsync(id, User.UserId(), cancellationToken);

        return replaced is null
            ? NotFound()
            : Ok(new BrowserAppKeyResponse(Describe(replaced.App), replaced.Secret));
    }

    /// <summary>Removes a browser app. Its key stops at once; what it sent stays until it ages out.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The app was removed.</response>
    /// <response code="404">No app has this ID.</response>
    [Authorize(Policy = VeyraPolicies.Admin)]
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteAsync(Guid id, CancellationToken cancellationToken) =>
        await _apps.DeleteAsync(id, User.UserId(), cancellationToken) ? NoContent() : NotFound();

    private static BrowserAppInput Input(BrowserAppRequest request) => new(
        request.Name ?? string.Empty,
        request.Service ?? string.Empty,
        request.Environment ?? string.Empty,
        request.Origins ?? [],
        request.VisitorRecordsPerMinute ?? BrowserAppRules.DefaultVisitorRecordsPerMinute,
        request.AppRecordsPerMinute ?? BrowserAppRules.DefaultAppRecordsPerMinute,
        request.TraceRatePercent,
        request.AllowLocalDevelopment);

    private BrowserAppResponse Describe(BrowserApp app) => new(
        app.Id,
        app.Name,
        app.Service,
        app.Environment,
        app.Origins,
        app.VisitorRecordsPerMinute,
        app.AppRecordsPerMinute,
        app.DisplayPrefix,
        app.CreatedAt,
        app.KeyReplacedAt,
        app.LastUsedAt,
        _traffic.LastHour(app.Id),
        app.TraceRatePercent,
        app.AllowLocalDevelopment,
        _traffic.LastSeen(app.Id));
}
