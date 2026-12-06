using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Access.Pins;
using Veyra.Access.Sessions;
using Veyra.Access.Teams;
using Veyra.Access.Users;
using Veyra.Core.Audit;
using Veyra.Core.Security;

namespace Veyra.Access.Api;

/// <summary>
/// View as (VEY-134, ADR 0047): an Admin previews exactly what a person sees, read-only, within their own session.
/// Starting and ending a preview are written to the audit trail.
/// </summary>
[ApiController]
[Route("api/v1/session/view-as")]
public sealed class PreviewController : ControllerBase
{
    private readonly UserStore _users;

    private readonly AccessCache _access;

    private readonly IAuditWriter _audit;

    private readonly IOptionsMonitor<AccessOptions> _options;

    private readonly TimeProvider _clock;

    private readonly PinStore _pins;

    /// <summary>Creates the controller. The Access module builds it, so its services can stay internal.</summary>
    /// <param name="users">The people.</param>
    /// <param name="access">Each person's computed access.</param>
    /// <param name="audit">The audit trail.</param>
    /// <param name="options">The access settings, for the session answer.</param>
    /// <param name="clock">The time of a preview.</param>
    /// <param name="pins">The people's pins, for the session answer.</param>
    internal PreviewController(
        UserStore users,
        AccessCache access,
        IAuditWriter audit,
        IOptionsMonitor<AccessOptions> options,
        TimeProvider clock,
        PinStore pins)
    {
        _users = users;
        _access = access;
        _audit = audit;
        _options = options;
        _clock = clock;
        _pins = pins;
    }

    /// <summary>Starts viewing as a person. Admins only; a preview cannot start inside another.</summary>
    /// <param name="id">The person's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The session as the person sees it, 404, or 400 for oneself.</returns>
    [HttpPost("{id:guid}")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType<SessionResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> StartAsync(Guid id, CancellationToken cancellationToken)
    {
        var admin = await _users.FindByIdAsync(User.UserId(), cancellationToken);
        var person = await _users.FindByIdAsync(id, cancellationToken);

        if (admin is null || User.SessionId() is not { } sessionId || person is null || person.Disabled)
        {
            return NotFound();
        }

        if (person.Id == admin.Id)
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: "You already see what you see.");
        }

        await HttpContext.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            SessionPrincipal.CreatePreview(admin, sessionId, person.Id));
        await RecordAsync(VeyraAudit.PreviewStarted, admin, person, "started viewing as", cancellationToken);

        return Ok(AccessResponses.Session(
            person,
            _options.CurrentValue,
            await _access.ForAsync(person, cancellationToken),
            await _pins.ListAsync(person.Id, cancellationToken)) with
        {
            PreviewBy = new PreviewByResponse(admin.Id, admin.DisplayName),
        });
    }

    /// <summary>Ends the preview; the Admin sees their own access again.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204, also when no preview was on.</returns>
    [HttpDelete]
    [Authorize]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> EndAsync(CancellationToken cancellationToken)
    {
        if (HttpCallerAccess.Preview(HttpContext) is { } preview && User.SessionId() is { } sessionId)
        {
            await HttpContext.SignInAsync(
                CookieAuthenticationDefaults.AuthenticationScheme,
                SessionPrincipal.Create(preview.Admin, sessionId));
            await RecordAsync(VeyraAudit.PreviewEnded, preview.Admin, preview.Person, "ended viewing as", cancellationToken);
        }

        return NoContent();
    }

    private Task RecordAsync(
        string action,
        AccessUser admin,
        AccessUser person,
        string what,
        CancellationToken cancellationToken) =>
        _audit.WriteAsync(
            [
                new AuditRecord(
                    _clock.GetUtcNow(),
                    VeyraAudit.Service,
                    null,
                    action,
                    admin.Email,
                    $"user {person.Email}",
                    "success",
                    $"{admin.Email} {what} {person.Email}.",
                    null,
                    null,
                    new Dictionary<string, string> { ["enduser.id"] = admin.Email },
                    new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service }),
            ],
            cancellationToken);
}
