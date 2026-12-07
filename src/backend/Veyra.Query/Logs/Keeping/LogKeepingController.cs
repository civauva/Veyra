using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Audit;
using Veyra.Core.Flow;
using Veyra.Core.LogKeeping;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Query.Logs.Keeping;

/// <summary>
/// Settings → Logs (ADR 0060, section 7): drop rules remove noisy lines before they are queued, and keep rules keep
/// some lines longer than the normal retention. Both change what is stored for everyone, so only Admins read and
/// change them, and each change is recorded in the audit trail.
/// </summary>
[ApiController]
[Route("api/v1/log-keeping")]
[Authorize(Policy = VeyraPolicies.Admin)]
public sealed class LogKeepingController : ControllerBase
{
    private readonly ILogDropRules _drop;
    private readonly ILogKeepRules _keep;
    private readonly IIngestionFlow _flow;
    private readonly ILogStorageUsage _usage;
    private readonly IAuditWriter _audit;
    private readonly TimeProvider _clock;

    /// <summary>Creates the controller. MVC calls it for every request.</summary>
    /// <param name="drop">The drop rules, kept by ingestion.</param>
    /// <param name="keep">The keep rules, kept by storage.</param>
    /// <param name="flow">The ingestion's figures, for the lines each rule dropped.</param>
    /// <param name="usage">The logs' size, for the retention and the size of a day.</param>
    /// <param name="audit">Records who changed the rules.</param>
    /// <param name="clock">When a change was made.</param>
    public LogKeepingController(
        ILogDropRules drop,
        ILogKeepRules keep,
        IIngestionFlow flow,
        ILogStorageUsage usage,
        IAuditWriter audit,
        TimeProvider clock)
    {
        _drop = drop;
        _keep = keep;
        _flow = flow;
        _usage = usage;
        _audit = audit;
        _clock = clock;
    }

    /// <summary>
    /// Reads the drop and keep rules, what the drop rules dropped, and the retention they work against.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The rules.</returns>
    [HttpGet]
    public Task<LogKeepingResponse> GetAsync(CancellationToken cancellationToken) => ReadAsync(cancellationToken);

    /// <summary>Replaces the drop rules, in order. Ingestion applies them at once.</summary>
    /// <param name="rules">The rules, in order.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The rules as saved.</returns>
    /// <response code="200">The rules were saved.</response>
    /// <response code="400">A rule does not parse, is empty, or there are more than 50.</response>
    [HttpPut("drop")]
    [Consumes("application/json")]
    [ProducesResponseType<LogKeepingResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SaveDropAsync(
        IReadOnlyList<LogDropRuleInput> rules,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(rules);

        var saved = rules
            .Select(rule => new LogDropRule(
                rule.Id ?? Guid.NewGuid(),
                rule.Query?.Trim() ?? string.Empty,
                rule.Enabled))
            .ToList();

        if (LogKeepingRules.DropProblem(saved) is { } problem)
        {
            return Problem(title: problem, statusCode: StatusCodes.Status400BadRequest);
        }

        await _drop.SaveAsync(saved, cancellationToken);
        await RecordAsync(
            VeyraAudit.DropRulesChanged,
            $"Saved {saved.Count} log drop rules, {saved.Count(rule => rule.Enabled)} on.",
            cancellationToken);

        return Ok(await ReadAsync(cancellationToken));
    }

    /// <summary>
    /// Replaces the keep rules, in order. They apply from the next retention run: lines already gone are not
    /// brought back.
    /// </summary>
    /// <param name="rules">The rules, in order.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The rules as saved.</returns>
    /// <response code="200">The rules were saved.</response>
    /// <response code="400">
    /// A rule does not parse, keeps lines outside 15 to 400 days, or there are more than 20.
    /// </response>
    [HttpPut("keep")]
    [Consumes("application/json")]
    [ProducesResponseType<LogKeepingResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SaveKeepAsync(
        IReadOnlyList<LogKeepRuleInput> rules,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(rules);

        var saved = rules
            .Select(rule => new LogKeepRule(
                rule.Id ?? Guid.NewGuid(),
                rule.Query?.Trim() ?? string.Empty,
                rule.Days))
            .ToList();

        if (LogKeepingRules.KeepProblem(saved) is { } problem)
        {
            return Problem(title: problem, statusCode: StatusCodes.Status400BadRequest);
        }

        await _keep.SaveAsync(saved, cancellationToken);
        await RecordAsync(VeyraAudit.KeepRulesChanged, $"Saved {saved.Count} log keep rules.", cancellationToken);

        return Ok(await ReadAsync(cancellationToken));
    }

    private async Task<LogKeepingResponse> ReadAsync(CancellationToken cancellationToken)
    {
        var drops = _flow.Snapshot().RuleDrops;
        var usage = await _usage.GetUsageAsync(cancellationToken);
        var drop = await _drop.ListAsync(cancellationToken);
        var keep = await _keep.ListAsync(cancellationToken);

        return new LogKeepingResponse(
            drop
                .Select(rule => new LogDropRuleResponse(
                    rule.Id,
                    rule.Query,
                    rule.Enabled,
                    drops.Where(dropped => dropped.Rule == rule.Id).Sum(dropped => dropped.LastHour)))
                .ToList(),
            keep.Select(rule => new LogKeepRuleResponse(rule.Id, rule.Query, rule.Days)).ToList(),
            drops.Where(dropped => dropped.Rule is null).Sum(dropped => dropped.LastHour),
            usage.RetentionDays,
            usage.DailyBytes,
            LogKeepingRules.MostDropRules,
            LogKeepingRules.MostKeepRules,
            LogKeepingRules.FewestKeepDays,
            LogKeepingRules.MostKeepDays);
    }

    private Task RecordAsync(string action, string message, CancellationToken cancellationToken) =>
        _audit.WriteAsync(
            [
                new AuditRecord(
                    _clock.GetUtcNow(),
                    VeyraAudit.Service,
                    null,
                    action,
                    User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "?",
                    "log keeping",
                    "success",
                    message,
                    null,
                    null,
                    new Dictionary<string, string>(),
                    new Dictionary<string, string>()),
            ],
            cancellationToken);
}
