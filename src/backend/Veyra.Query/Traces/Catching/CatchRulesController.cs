using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Traces.Catching;

namespace Veyra.Query.Traces.Catching;

/// <summary>
/// A browser app's catch rules (ADR 0086): which clicks it traces beyond its rate, until a rule has caught enough or its
/// time is up. View on Traces lists them; Edit makes and stops them.
/// </summary>
[ApiController]
[Route("api/v1/traces/catch-rules")]
[Authorize(Policy = AreaPolicies.TracesView)]
public sealed class CatchRulesController : ControllerBase
{
    private readonly ICatchRules _rules;
    private readonly IBrowserAppKeys _apps;
    private readonly ICallerAccess _access;
    private readonly TimeProvider _clock;

    /// <summary>Creates the controller.</summary>
    /// <param name="rules">Keeps the rules.</param>
    /// <param name="apps">Finds the browser app of a service, and its sites.</param>
    /// <param name="access">The person's access, whose blocks the rules keep to (ADR 0047).</param>
    /// <param name="clock">The clock for the rules' ends.</param>
    public CatchRulesController(ICatchRules rules, IBrowserAppKeys apps, ICallerAccess access, TimeProvider clock)
    {
        _rules = rules;
        _apps = apps;
        _access = access;
        _clock = clock;
    }

    /// <summary>Lists a browser app's rules: the active ones and those that ended in the last day.</summary>
    /// <param name="service">The app's service.</param>
    /// <param name="environment">The app's environment.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The rules, or 404 when the person does not see the service.</returns>
    [HttpGet]
    [ProducesResponseType<CatchRulesResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] string service,
        [FromQuery] string environment,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(service) || string.IsNullOrWhiteSpace(environment) || !Sees(service, environment))
        {
            return NotFound();
        }

        var app = await _apps.FindAsync(service, environment, cancellationToken);

        if (app is null)
        {
            return Ok(new CatchRulesResponse([], 0, CatchRule.MaxActive, BrowserApp: false));
        }

        var now = _clock.GetUtcNow();
        var rules = await _rules.ListAsync(service, environment, cancellationToken);

        return Ok(new CatchRulesResponse(
            [.. rules.Select(rule => Describe(rule, now))],
            rules.Count(rule => rule.IsActive(now)),
            CatchRule.MaxActive,
            BrowserApp: true));
    }

    /// <summary>
    /// Makes a rule. Browsers learn it within a minute. A rule of one browser comes with the link that marks it, shown
    /// only now.
    /// </summary>
    /// <param name="request">What to catch, whose, and until when.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>
    /// 201 with the rule; 400 when the request is not valid; 404 when the service is no browser app the person sees;
    /// 409 when the app has as many active rules as it may.
    /// </returns>
    [HttpPost]
    [Authorize(Policy = AreaPolicies.TracesEdit)]
    [ProducesResponseType<CreatedCatchRuleResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateAsync(
        [FromBody] CatchRuleRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (CatchRuleRequestRules.Problem(request) is { } problem)
        {
            return Problem(title: problem, statusCode: StatusCodes.Status400BadRequest);
        }

        var service = request.Service!.Trim();
        var environment = request.Environment!.Trim();

        if (!Sees(service, environment))
        {
            return NotFound();
        }

        var app = await _apps.FindAsync(service, environment, cancellationToken);

        if (app is null)
        {
            return Problem(
                title: "Only a browser app catches clicks; this service is none.",
                statusCode: StatusCodes.Status404NotFound);
        }

        var now = _clock.GetUtcNow();
        var created = await _rules.CreateAsync(
            new NewCatchRule(
                service,
                environment,
                Blank(request.Action),
                Blank(request.Route),
                request.OnlyMine,
                request.SlowerThanMs,
                request.FailedOnly,
                request.MaxTraces,
                now.AddMinutes(request.Minutes ?? CatchRuleRequestRules.DefaultMinutes),
                CallerId(),
                User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? "?"),
            cancellationToken);

        if (created is null)
        {
            return Problem(
                title: $"The app has {CatchRule.MaxActive} active rules, as many as it may. Stop one first.",
                statusCode: StatusCodes.Status409Conflict);
        }

        // The link opens the app's first site; the page's helper keeps the code in that tab and takes it out of the
        // address.
        var link = created.Code is null
            ? null
            : $"{app.Origins[0].TrimEnd('/')}/?veyra-catch={Uri.EscapeDataString(created.Code)}";

        return StatusCode(
            StatusCodes.Status201Created,
            new CreatedCatchRuleResponse(Describe(created.Rule, now), link));
    }

    /// <summary>Stops a rule at once; it keeps what it caught.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="service">The app's service.</param>
    /// <param name="environment">The app's environment.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The stopped rule, or 404 when there is none the person sees.</returns>
    [HttpPost("{id:guid}/stop")]
    [Authorize(Policy = AreaPolicies.TracesEdit)]
    [ProducesResponseType<CatchRuleResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> StopAsync(
        Guid id,
        [FromQuery] string service,
        [FromQuery] string environment,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(service) || string.IsNullOrWhiteSpace(environment) || !Sees(service, environment))
        {
            return NotFound();
        }

        var listed = await _rules.ListAsync(service, environment, cancellationToken);

        // Only a rule of the app named, so a person cannot stop a rule of an app they do not see by its ID.
        if (listed.All(rule => rule.Id != id))
        {
            return NotFound();
        }

        var stopped = await _rules.StopAsync(id, cancellationToken);

        return stopped is null ? NotFound() : Ok(Describe(stopped, _clock.GetUtcNow()));
    }

    private bool Sees(string service, string environment) =>
        _access.Current.Scope.SeesBlock(AlertBlockKind.Service, environment, service);

    private Guid CallerId() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;

    private CatchRuleResponse Describe(CatchRule rule, DateTimeOffset now) => new(
        rule.Id,
        rule.Action,
        rule.Route,
        rule.OnlyMine,
        rule.SlowerThanMs,
        rule.FailedOnly,
        rule.MaxTraces,
        rule.EndsAt,
        rule.Caught,
        rule.IsActive(now),
        rule.CreatedByName,
        rule.CreatedAt,
        rule.StoppedAt,
        rule.CreatedBy == CallerId());

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
