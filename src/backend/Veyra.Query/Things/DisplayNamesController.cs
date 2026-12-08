using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Audit;
using Veyra.Core.Security;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Things;

/// <summary>
/// Display names (ADR 0072): the names people give things. Everyone signed in reads those of the things they see, so
/// every screen can name a thing the way people call it; Admins set and clear them, and the audit trail records it.
/// </summary>
[ApiController]
[Route("api/v1/display-names")]
[Authorize]
public sealed class DisplayNamesController : ControllerBase
{
    private readonly DisplayNameService _names;

    private readonly ICallerAccess _access;

    private readonly IAuditWriter _audit;

    private readonly TimeProvider _clock;

    /// <summary>Creates the controller. The Query module builds it, so its service can stay internal.</summary>
    /// <param name="names">Sets and lists display names.</param>
    /// <param name="access">The person's access: a name is listed only when its thing is seen (ADR 0047).</param>
    /// <param name="audit">Where every change is recorded (ADR 0041).</param>
    /// <param name="clock">The time of a change.</param>
    internal DisplayNamesController(
        DisplayNameService names,
        ICallerAccess access,
        IAuditWriter audit,
        TimeProvider clock)
    {
        _names = names;
        _access = access;
        _audit = audit;
        _clock = clock;
    }

    /// <summary>
    /// The display names of the things the person sees in some environment, by kind and name. A name of a thing they
    /// do not see is left out, so a name never reveals a thing.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The names.</returns>
    [HttpGet]
    public async Task<DisplayNameListResponse> ListAsync(CancellationToken cancellationToken)
    {
        var scope = _access.Current.Scope;

        return new DisplayNameListResponse(
            (await _names.ListAsync(cancellationToken))
                .Where(name => scope.SeesBlockAnywhere(name.Kind, name.Name))
                .Select(name => new DisplayNameResponse(DisplayNameKinds.Text(name.Kind), name.Name, name.DisplayName))
                .ToList());
    }

    /// <summary>
    /// Sets a thing's display name, or clears it when it is empty. The thing keeps its name in telemetry, alerts, and
    /// history; nothing moves.
    /// </summary>
    /// <param name="request">The thing and its display name.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The thing's display name, or no content when it was cleared.</returns>
    /// <response code="200">The display name was set.</response>
    /// <response code="204">The display name was cleared.</response>
    /// <response code="400">The thing or the name breaks a rule; the title says which.</response>
    [HttpPut]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [Consumes("application/json")]
    [ProducesResponseType<DisplayNameResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SetAsync(DisplayNameRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!DisplayNameKinds.TryParse(request.Kind, out var kind))
        {
            return Problem(
                title: "Only a service, a host, a database server, or a container takes a display name.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var by = User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "?";
        DisplayNameChange change;

        try
        {
            change = await _names.SetAsync(kind, request.Name, request.DisplayName, by, cancellationToken);
        }
        catch (DisplayNameValidationException problem)
        {
            return Problem(title: problem.Message, statusCode: StatusCodes.Status400BadRequest);
        }

        if (change.Before != change.After)
        {
            await _audit.WriteAsync(
                [
                    new AuditRecord(
                        _clock.GetUtcNow(),
                        VeyraAudit.Service,
                        null,
                        VeyraAudit.DisplayNameChanged,
                        by,
                        $"{request.Kind} {request.Name}",
                        "success",
                        $"display name {Quoted(change.Before)} → {Quoted(change.After)}",
                        null,
                        null,
                        new Dictionary<string, string>(),
                        new Dictionary<string, string>()),
                ],
                cancellationToken);
        }

        return change.After is { } after
            ? Ok(new DisplayNameResponse(request.Kind, request.Name, after))
            : NoContent();
    }

    private static string Quoted(string? name) => name is null ? "none" : $"\"{name}\"";
}
