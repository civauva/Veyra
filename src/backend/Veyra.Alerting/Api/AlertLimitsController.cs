using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Assistant;
using Veyra.Alerting.Ignores;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Alerting.Api;

/// <summary>
/// The limits of the rules that watch a thing (ADR 0070), so the Assistant reads the page's figures against the same
/// thresholds the alerts use, and its words change when an Admin changes a level.
/// </summary>
[ApiController]
[Route("api/v1/alerts/limits")]
[Authorize(Policy = AreaPolicies.AlertsView)]
public sealed class AlertLimitsController : ControllerBase
{
    private readonly AlertIgnores _ignores;
    private readonly IOptionsMonitor<AlertingOptions> _options;
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its services can stay internal.</summary>
    /// <param name="ignores">The ignores, which say whether a rule is ignored on the thing.</param>
    /// <param name="options">The Alerting settings, which hold the levels.</param>
    /// <param name="access">The person's access, whose blocks the answer keeps to (ADR 0047).</param>
    internal AlertLimitsController(
        AlertIgnores ignores,
        IOptionsMonitor<AlertingOptions> options,
        ICallerAccess access)
    {
        _ignores = ignores;
        _options = options;
        _access = access;
    }

    /// <summary>
    /// Lists the limits of each built-in rule that watches the thing, in the rule's unit, and whether the rule is
    /// ignored on the whole thing now.
    /// </summary>
    /// <param name="thing">The thing's ID, <c>kind:environment:name</c>, as its page names it.</param>
    /// <param name="cancellationToken">Cancels the read when the client goes away.</param>
    /// <returns>The limits, in the order screens list the rules.</returns>
    /// <response code="200">The limits; none for a thing no built-in rule watches.</response>
    /// <response code="400">The ID is not a thing's.</response>
    /// <response code="404">The person does not see the thing (ADR 0047).</response>
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<AlertLimitResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ListAsync([FromQuery] string? thing, CancellationToken cancellationToken)
    {
        if (!ThingIds.TryParse(thing, out var id))
        {
            return Problem(
                title: "Name the thing as kind:environment:name.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        // Jobs and checks are not blocks: their limits are the same for every one, and they have no ignores of their
        // own to tell.
        var block = AlertSubject.TryParseKind(id.Kind, out var kind) ? kind : (AlertBlockKind?)null;

        // Hosts, database servers, and containers name no environment: a team kept to environments sees them where
        // it sees them anywhere, as ignores do.
        if (block is { } seen && !Sees(seen, id))
        {
            return NotFound();
        }

        var ignored = block is { } blockKind
            ? (await _ignores.ListAsync(null, blockKind, id.Name, cancellationToken))
                .Where(ignore => ignore.Part is null)
                .Select(ignore => ignore.Rule)
                .ToHashSet(StringComparer.Ordinal)
            : [];
        var settings = _options.CurrentValue;

        return Ok(ThingRules.Of(id.Kind)
            .Select(rule =>
            {
                var levels = RuleSettings.For(rule, settings);

                return new AlertLimitResponse(
                    rule,
                    levels.Advice,
                    levels.Warning,
                    levels.Critical,
                    levels.Window.TotalMinutes,
                    AlertRules.LowerIsWorse(rule),
                    AlertSummaries.Enabled(rule, settings),
                    ignored.Contains(rule));
            })
            .ToList());
    }

    private bool Sees(AlertBlockKind kind, ThingId id) =>
        id.EnvironmentOrNull is { } environment
            ? _access.Current.Scope.SeesBlock(kind, environment, id.Name)
            : _access.Current.Scope.SeesBlockAnywhere(kind, id.Name);
}
