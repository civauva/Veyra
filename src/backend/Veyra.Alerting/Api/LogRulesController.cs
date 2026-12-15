using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.LogRules;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Api;

/// <summary>
/// Alert rules on your own log queries (ADR 0060 section 5): Viewers read them, Editors save, change, and delete them.
/// A rule is on a service or a host, so a person sees and saves only the rules on blocks their teams see (ADR 0047).
/// </summary>
[ApiController]
[Route("api/v1/alerts/log-rules")]
[Authorize(Policy = AreaPolicies.AlertsView)]
[AlertingErrors]
public sealed class LogRulesController : ControllerBase
{
    private readonly LogRuleService _rules;
    private readonly AlertStore _alerts;
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its services can stay internal.</summary>
    /// <param name="rules">Saves, changes, and deletes the rules.</param>
    /// <param name="alerts">The open alerts, for each rule's state.</param>
    /// <param name="access">The person's access, whose blocks the rules keep to (ADR 0047).</param>
    internal LogRulesController(LogRuleService rules, AlertStore alerts, ICallerAccess access)
    {
        _rules = rules;
        _alerts = alerts;
        _access = access;
    }

    /// <summary>Lists the rules on blocks the person sees, by name, each with the level of its open alert.</summary>
    /// <param name="cancellationToken">Cancels the query when the client goes away.</param>
    /// <returns>The rules and the most Veyra keeps.</returns>
    /// <response code="200">The rules.</response>
    [HttpGet]
    [ProducesResponseType<LogRuleListResponse>(StatusCodes.Status200OK)]
    public async Task<LogRuleListResponse> ListAsync(CancellationToken cancellationToken)
    {
        var rules = await _rules.ListAsync(cancellationToken);
        var open = await OpenAsync(cancellationToken);

        return new LogRuleListResponse(
            rules
                .Where(state => Sees(state.Rule.Subject))
                .Select(state => LogRuleResponse.From(state, open.GetValueOrDefault(state.Rule.Key)))
                .ToList(),
            _rules.MaxRules);
    }

    /// <summary>One rule.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="cancellationToken">Cancels the query when the client goes away.</param>
    /// <returns>The rule.</returns>
    /// <response code="200">The rule.</response>
    /// <response code="404">No rule has the ID, or the person's teams do not see its block.</response>
    [HttpGet("{id:guid}")]
    [ProducesResponseType<LogRuleResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await _rules.FindAsync(id, cancellationToken) is not { } state || !Sees(state.Rule.Subject))
        {
            return NotFound();
        }

        var open = await OpenAsync(cancellationToken);

        return Ok(LogRuleResponse.From(state, open.GetValueOrDefault(state.Rule.Key)));
    }

    /// <summary>Saves a new rule. It counts the lines written from the next batch on.</summary>
    /// <param name="input">The rule.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The rule as saved.</returns>
    /// <response code="201">The rule was saved.</response>
    /// <response code="400">
    /// A field is wrong, named in <c>errors</c>, such as an environment, block, or field the person's teams do not see;
    /// or Veyra keeps the most rules already.
    /// </response>
    /// <response code="403">The person is not an Editor.</response>
    /// <response code="404">The person's teams do not see the service or host.</response>
    /// <response code="409">Another rule has the name.</response>
    [HttpPost]
    [Authorize(Policy = AreaPolicies.AlertsEdit)]
    [Consumes("application/json")]
    [ProducesResponseType<LogRuleResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateAsync(LogRuleInput input, CancellationToken cancellationToken)
    {
        if (Check(input) is { } problem)
        {
            return problem;
        }

        var draft = Draft(input);

        if (!Sees(draft.Subject))
        {
            return NotFound();
        }

        if (Refused(draft) is { } refused)
        {
            return refused;
        }

        var state = await _rules.CreateAsync(draft, Actor(), cancellationToken);

        return Created($"/api/v1/alerts/log-rules/{state.Rule.Id}", LogRuleResponse.From(state, null));
    }

    /// <summary>
    /// Changes a rule. A changed query or environment starts a new version: it counts from zero, so a rule on too
    /// few lines waits a whole window again before it alerts.
    /// </summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="input">The rule as it should be.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The rule as saved.</returns>
    /// <response code="200">The rule was changed.</response>
    /// <response code="400">A field is wrong, named in <c>errors</c>.</response>
    /// <response code="403">The person is not an Editor.</response>
    /// <response code="404">No rule has the ID, or the person's teams do not see its block or the new one.</response>
    /// <response code="409">Another rule has the name.</response>
    [HttpPut("{id:guid}")]
    [Authorize(Policy = AreaPolicies.AlertsEdit)]
    [Consumes("application/json")]
    [ProducesResponseType<LogRuleResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> UpdateAsync(Guid id, LogRuleInput input, CancellationToken cancellationToken)
    {
        if (Check(input) is { } problem)
        {
            return problem;
        }

        var draft = Draft(input);

        if (await _rules.FindAsync(id, cancellationToken) is not { } before
            || !Sees(before.Rule.Subject)
            || !Sees(draft.Subject))
        {
            return NotFound();
        }

        if (Refused(draft) is { } refused)
        {
            return refused;
        }

        if (await _rules.UpdateAsync(id, draft, Actor(), cancellationToken) is not { } state)
        {
            return NotFound();
        }

        var open = await OpenAsync(cancellationToken);

        return Ok(LogRuleResponse.From(state, open.GetValueOrDefault(state.Rule.Key)));
    }

    /// <summary>Deletes a rule. Its open alert resolves at the next check.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The rule was deleted.</response>
    /// <response code="403">The person is not an Editor.</response>
    /// <response code="404">No rule has the ID, or the person's teams do not see its block.</response>
    [HttpDelete("{id:guid}")]
    [Authorize(Policy = AreaPolicies.AlertsEdit)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await _rules.FindAsync(id, cancellationToken) is not { } state || !Sees(state.Rule.Subject))
        {
            return NotFound();
        }

        return await _rules.DeleteAsync(id, Actor(), cancellationToken) ? NoContent() : NotFound();
    }

    // Each wrong field by its name, as ASP.NET Core answers a model that does not bind, so the editor marks the field.
    private ActionResult? Check(LogRuleInput? input)
    {
        if (input is null)
        {
            return ValidationProblem(title: "Send the rule as JSON.");
        }

        var errors = LogRuleValidation.Validate(input, out _);

        if (errors.Count == 0)
        {
            return null;
        }

        return ValidationProblem(new ValidationProblemDetails(errors.ToDictionary())
        {
            Title = "The rule cannot be saved as it is.",
            Status = StatusCodes.Status400BadRequest,
        });
    }

    // A rule counts what its environment, query, and fields find, so it keeps to what the person may read (VEY-245).
    private ActionResult? Refused(LogRuleDraft draft)
    {
        if (LogRuleAccess.Problem(draft, _access.Current) is not { } problem)
        {
            return null;
        }

        return ValidationProblem(new ValidationProblemDetails(
            new Dictionary<string, string[]>(StringComparer.Ordinal) { [problem.Field] = [problem.Message] })
        {
            Title = "Your teams cannot count this.",
            Status = StatusCodes.Status400BadRequest,
        });
    }

    private static LogRuleDraft Draft(LogRuleInput input)
    {
        LogRuleValidation.Validate(input, out var draft);

        return draft!;
    }

    // The level of each rule's open alert, by the alerts' rule name.
    private async Task<Dictionary<string, AlertSeverity>> OpenAsync(CancellationToken cancellationToken) =>
        (await _alerts.ListOpenOfLogRulesAsync(cancellationToken))
            .GroupBy(alert => alert.Rule, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Max(alert => alert.Severity), StringComparer.Ordinal);

    private bool Sees(AlertSubject subject) => _access.Current.Scope.SeesBlockAnywhere(subject.Kind, subject.Name);

    // Who is signed in, from the session's claims (ADR 0008): the display name, or the email without one.
    private string Actor() =>
        User.FindFirstValue(ClaimTypes.Name) is { Length: > 0 } name
            ? name
            : User.FindFirstValue(ClaimTypes.Email) ?? "Someone";
}
