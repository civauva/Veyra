using Microsoft.Extensions.Options;
using Veyra.Alerting.Advice;
using Veyra.Alerting.AgentLoss;
using Veyra.Alerting.AgentOutdated;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.ErrorRates;
using Veyra.Alerting.Ignores;
using Veyra.Alerting.Issues;
using Veyra.Alerting.Jobs;
using Veyra.Alerting.LogRules;
using Veyra.Alerting.MetricRules;
using Veyra.Alerting.NPlusOne;
using Veyra.Alerting.Uptime;

namespace Veyra.Alerting;

/// <summary>
/// One run of every built-in rule: drops alerts that resolved longer ago than the history is kept, then evaluates the
/// error-rate rule, the metric rules, the rule for agents losing telemetry, and the other rules of their own.
/// </summary>
/// <param name="store">Where alerts are kept.</param>
/// <param name="errorRates">The error-rate rule.</param>
/// <param name="metrics">The metric rules.</param>
/// <param name="options">The Alerting settings with the history length.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="ignores">The ignores (ADR 0031), read again before the rules, so an ended one stops holding.</param>
/// <param name="agentLoss">The rule for agents losing telemetry (ADR 0032); none in tests of the other rules.</param>
/// <param name="nPlusOne">The rule for N+1 queries on a route (ADR 0035); none in tests of the other rules.</param>
/// <param name="newIssues">The rule for new and regressed issues (ADR 0036); none in tests of the other rules.</param>
/// <param name="uptime">The rules over uptime checks (ADR 0049); none without the Uptime module.</param>
/// <param name="jobFailed">The rule for traced jobs whose run failed (ADR 0059); none in tests of the other rules.</param>
/// <param name="findings">
/// The stored findings of the Advice list (ADR 0067), whose gone ones are dropped after 90 days; none in tests of the
/// rules.
/// </param>
/// <param name="logRules">The rules on log queries (ADR 0060); none in tests of the other rules.</param>
/// <param name="agentOutdated">
/// The rule for agents installed with an older Veyra (VEY-127); none in tests of the other rules.
/// </param>
internal sealed class AlertRuleRun(
    AlertStore store,
    ErrorRateEvaluator errorRates,
    MetricRuleEvaluator metrics,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    AlertIgnores? ignores = null,
    AgentLossEvaluator? agentLoss = null,
    NPlusOneEvaluator? nPlusOne = null,
    IssueAlertEvaluator? newIssues = null,
    UptimeEvaluator? uptime = null,
    JobFailedEvaluator? jobFailed = null,
    FindingStore? findings = null,
    LogRuleEvaluator? logRules = null,
    AgentOutdatedEvaluator? agentOutdated = null)
{
    /// <summary>Runs every rule once.</summary>
    /// <remarks>
    /// The error-rate rule runs before the metric rules, so a failing metric read does not hold it back; the failure
    /// still ends the run and is logged by <see cref="AlertEvaluation"/>.
    /// </remarks>
    /// <param name="cancellationToken">Cancels the run.</param>
    /// <returns>A task that completes when every alert is up to date.</returns>
    public async Task RunAsync(CancellationToken cancellationToken)
    {
        var history = TimeSpan.FromDays(options.CurrentValue.HistoryDays);

        await store.DeleteResolvedBeforeAsync(clock.GetUtcNow() - history, cancellationToken);

        if (findings is not null)
        {
            await findings.DeleteGoneBeforeAsync(clock.GetUtcNow() - FindingStore.Kept, cancellationToken);
        }

        if (ignores is not null)
        {
            await ignores.RefreshAsync(cancellationToken);
        }

        await errorRates.EvaluateAsync(cancellationToken);
        await metrics.EvaluateAsync(cancellationToken);

        if (agentLoss is not null)
        {
            await agentLoss.EvaluateAsync(cancellationToken);
        }

        if (agentOutdated is not null)
        {
            await agentOutdated.EvaluateAsync(cancellationToken);
        }

        if (nPlusOne is not null)
        {
            await nPlusOne.EvaluateAsync(cancellationToken);
        }

        if (newIssues is not null)
        {
            await newIssues.EvaluateAsync(cancellationToken);
        }

        if (uptime is not null)
        {
            await uptime.EvaluateAsync(cancellationToken);
        }

        if (jobFailed is not null)
        {
            await jobFailed.EvaluateAsync(cancellationToken);
        }

        if (logRules is not null)
        {
            await logRules.EvaluateAsync(cancellationToken);
        }
    }
}
