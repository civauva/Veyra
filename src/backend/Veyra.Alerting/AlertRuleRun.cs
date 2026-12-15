using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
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
using Veyra.Alerting.NotReporting;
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
/// <param name="notReporting">
/// The rule for database servers and hosts that stopped reporting (VEY-249); none in tests of the other rules. It runs
/// first, so the other rules see what is silent before they close an alert.
/// </param>
/// <param name="logger">Receives each rule's failure; none in tests.</param>
internal sealed partial class AlertRuleRun(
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
    AgentOutdatedEvaluator? agentOutdated = null,
    NotReportingEvaluator? notReporting = null,
    ILogger<AlertRuleRun>? logger = null)
{
    private readonly ILogger _logger = logger ?? NullLogger<AlertRuleRun>.Instance;

    /// <summary>Runs every rule once.</summary>
    /// <remarks>
    /// Each rule runs on its own (VEY-247): one whose read fails, or whose data breaks it, is logged and the rules
    /// after it still run, so a single broken rule never silences every alert. Should any fail, the run throws
    /// <see cref="AlertRulesFailedException"/> at the end, and <see cref="AlertEvaluation"/> reports the run as failed.
    /// Cancellation stops the run at once.
    /// </remarks>
    /// <param name="cancellationToken">Cancels the run.</param>
    /// <returns>A task that completes when every alert is up to date.</returns>
    /// <exception cref="AlertRulesFailedException">One rule or more failed; the others ran.</exception>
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

        var failed = new List<string>();
        Exception? first = null;

        // Each rule's name says in the log which one broke; the evaluators share no interface, so each is a lambda.
        (string Name, Func<CancellationToken, Task>? Evaluate)[] rules =
        [
            ("not-reporting", notReporting is null ? null : notReporting.EvaluateAsync),
            ("error-rate", errorRates.EvaluateAsync),
            ("metrics", metrics.EvaluateAsync),
            ("agent-loss", agentLoss is null ? null : agentLoss.EvaluateAsync),
            ("agent-outdated", agentOutdated is null ? null : agentOutdated.EvaluateAsync),
            ("n-plus-one", nPlusOne is null ? null : nPlusOne.EvaluateAsync),
            ("new-issues", newIssues is null ? null : newIssues.EvaluateAsync),
            ("uptime", uptime is null ? null : uptime.EvaluateAsync),
            ("job-failed", jobFailed is null ? null : jobFailed.EvaluateAsync),
            ("log-rules", logRules is null ? null : logRules.EvaluateAsync),
        ];

        foreach (var (name, evaluate) in rules)
        {
            if (evaluate is null)
            {
                continue;
            }

            try
            {
                await evaluate(cancellationToken);
            }
            catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
            {
                LogRuleFailed(exception, name);
                failed.Add(name);
                first ??= exception;
            }
        }

        if (first is not null)
        {
            throw new AlertRulesFailedException(failed, first);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Alert rule {Rule} failed; the other rules still ran")]
    private partial void LogRuleFailed(Exception exception, string rule);
}
