using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.Ignores;
using Veyra.Alerting.LogRules;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Api;

/// <summary>
/// Ignoring a rule on one target, on one part of it or on every part (ADR 0031). Ignoring a rule everywhere is the
/// rule's switch on the Settings screen.
/// </summary>
[ApiController]
[Route("api/v1/alerts/ignores")]
[Authorize(Policy = AreaPolicies.AlertsView)]
[AlertingErrors]
public sealed class AlertIgnoresController : ControllerBase
{
    private const int _maxHours = 8760;
    private const int _maxName = 512;

    private readonly AlertIgnores _ignores;
    private readonly TimeProvider _clock;
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its services can stay internal.</summary>
    /// <param name="ignores">Lists, makes, and undoes the ignores.</param>
    /// <param name="clock">The clock that decides what now is.</param>
    /// <param name="access">The person's access, whose blocks the ignores keep to (ADR 0047).</param>
    internal AlertIgnoresController(AlertIgnores ignores, TimeProvider clock, ICallerAccess access)
    {
        _ignores = ignores;
        _clock = clock;
        _access = access;
    }

    /// <summary>Lists the ignores that hold, the newest first.</summary>
    /// <param name="rule">Only the ignores of this rule, for its page.</param>
    /// <param name="kind">Only the ignores of this kind of block; goes with <paramref name="name"/>.</param>
    /// <param name="name">Only the ignores of this block, for its screen.</param>
    /// <param name="cancellationToken">Cancels the query when the client goes away.</param>
    /// <returns>The ignores.</returns>
    /// <response code="200">The ignores.</response>
    /// <response code="400">The kind is not a kind of block.</response>
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<AlertIgnoreResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        string? rule,
        string? kind,
        string? name,
        CancellationToken cancellationToken)
    {
        var parsed = kind is null ? (AlertBlockKind?)null : Kind(kind);
        var ignores = await _ignores.ListAsync(rule, parsed, name, cancellationToken);

        return Ok(ignores.Where(ignore => Sees(ignore.Kind, ignore.Name)).Select(AlertIgnoreResponse.From).ToList());
    }

    /// <summary>
    /// Ignores a rule on one target, on one part or on every part. The open alerts it covers end at once, as ignored.
    /// Ignoring the same line again replaces its end.
    /// </summary>
    /// <param name="request">The rule, the target, the part, and how long.</param>
    /// <param name="cancellationToken">Cancels the writes when the client goes away.</param>
    /// <returns>The ignore.</returns>
    /// <response code="201">The ignore.</response>
    /// <response code="400">The rule, the kind, the name, or the hours are not valid.</response>
    /// <response code="403">
    /// The signed-in person is not an Editor or Admin, or their teams see only some environments or blocks.
    /// </response>
    /// <response code="404">The person's teams do not see the target (ADR 0047).</response>
    [HttpPost]
    [Authorize(Policy = AreaPolicies.AlertsEdit)]
    [ProducesResponseType<AlertIgnoreResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> IgnoreAsync(
        [FromBody] AlertIgnoreRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var rule = request.Rule ?? string.Empty;

        if (!AlertRules.All.Contains(rule) && RuleCatalog.Find(rule) is null && !LogRuleIds.TryParse(rule, out _))
        {
            throw new AlertingValidationException($"There is no rule named \"{rule}\".");
        }

        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Length > _maxName)
        {
            throw new AlertingValidationException("Name the service, host, database server, or container to ignore.");
        }

        if (request.Hours is < 1 or > _maxHours)
        {
            throw new AlertingValidationException($"An ignore lasts from 1 to {_maxHours} hours, or until undone.");
        }

        // A target the person does not see is not found, as one that does not exist (ADR 0047).
        if (!Sees(Kind(request.Kind), request.Name))
        {
            return NotFound();
        }

        if (Limited() is { } limited)
        {
            return limited;
        }

        var now = _clock.GetUtcNow();
        var (userId, by) = Actor();
        var ignore = new AlertIgnore(
            Guid.CreateVersion7(now),
            rule,
            Kind(request.Kind),
            request.Name,
            string.IsNullOrEmpty(request.Part) ? null : request.Part,
            request.Hours is { } hours ? now.AddHours(hours) : null,
            now,
            userId,
            by);

        var saved = await _ignores.IgnoreAsync(ignore, cancellationToken);

        return Created($"/api/v1/alerts/ignores/{saved.Id}", AlertIgnoreResponse.From(saved));
    }

    /// <summary>Undoes an ignore. The next rule run judges its lines again.</summary>
    /// <param name="id">The ignore's ID.</param>
    /// <param name="cancellationToken">Cancels the delete when the client goes away.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The ignore is undone.</response>
    /// <response code="403">
    /// The signed-in person is not an Editor or Admin, or their teams see only some environments or blocks.
    /// </response>
    /// <response code="404">No ignore has this ID.</response>
    [HttpDelete("{id:guid}")]
    [Authorize(Policy = AreaPolicies.AlertsEdit)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> StopAsync(Guid id, CancellationToken cancellationToken)
    {
        // An ignore of a target the person does not see is not found (ADR 0047).
        if (_access.Current.Scope.Blocks is not null
            && (await _ignores.ListAsync(null, null, null, cancellationToken)).FirstOrDefault(ignore => ignore.Id == id)
                is { } known
            && !Sees(known.Kind, known.Name))
        {
            return NotFound();
        }

        if (Limited() is { } limited)
        {
            return limited;
        }

        return await _ignores.StopAsync(id, cancellationToken) ? NoContent() : NotFound();
    }

    // An ignore has no environment, so it silences its rule on the target in every one (ADR 0031): only someone whose
    // teams see every environment and block may set or undo one, or a staging Editor could mute production (VEY-245).
    private ObjectResult? Limited() =>
        _access.Current.Scope.IsLimited
            ? Problem(
                title: "An ignore silences the rule in every environment.",
                detail: "Your teams see only some environments or blocks, so ask someone who sees all of them.",
                statusCode: StatusCodes.Status403Forbidden)
            : null;

    // An ignore has no environment: its target is seen when it is one of the person's blocks in an environment they
    // see (ADR 0047).
    private bool Sees(AlertBlockKind kind, string name) => _access.Current.Scope.SeesBlockAnywhere(kind, name);

    private static AlertBlockKind Kind(string? kind) =>
        AlertSubject.TryParseKind(kind, out var parsed)
            ? parsed
            : throw new AlertingValidationException(
                "The kind is service, host, database, container, or check.");

    // Who is signed in, from the session's claims (ADR 0008): the user's ID and display name, or their email when the
    // session carries no name.
    private (Guid? Id, string Name) Actor()
    {
        var id = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var parsed) ? parsed : (Guid?)null;
        var name = User.FindFirstValue(ClaimTypes.Name) is { Length: > 0 } displayName
            ? displayName
            : User.FindFirstValue(ClaimTypes.Email) ?? "Someone";

        return (id, name);
    }
}
