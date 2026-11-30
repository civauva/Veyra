using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Issues;

/// <summary>
/// Runs the rule for new and regressed issues (VEY-98, ADR 0036): every open issue first seen, or come back, in the
/// last day raises one alert on its service, about that issue; the alert closes once the issue is resolved or ignored,
/// or the day has passed.
/// </summary>
/// <param name="issues">The issues.</param>
/// <param name="store">Where alerts are kept.</param>
/// <param name="transitions">Applies the rule's verdicts to the alerts.</param>
/// <param name="options">The Alerting settings with the rule's switch.</param>
/// <param name="clock">The time now.</param>
internal sealed class IssueAlertEvaluator(
    IssueStore issues,
    AlertStore store,
    AlertTransitions transitions,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock)
{
    /// <summary>Evaluates the rule as of now.</summary>
    /// <param name="cancellationToken">Cancels the evaluation.</param>
    /// <returns>A task that completes when every alert is up to date.</returns>
    public async Task EvaluateAsync(CancellationToken cancellationToken)
    {
        if (!options.CurrentValue.NewIssue.Enabled)
        {
            return;
        }

        var now = clock.GetUtcNow();
        var recent = await issues.ListRecentAsync(now - IssueRule.Window, cancellationToken);
        var judged = recent.ToDictionary(
            issue => new Key(
                issue.Environment.Length == 0 ? null : issue.Environment,
                issue.Service,
                IssueRule.Part(issue)),
            issue => IssueRule.Judge(issue, now));
        var open = (await store.ListOpenAsync(AlertRules.NewIssue, cancellationToken))
            .ToDictionary(alert => new Key(alert.Environment, alert.Subject.Name, alert.Subject.Part ?? string.Empty));

        // An open alert whose issue is no longer new is judged too, so it closes.
        foreach (var key in judged.Keys.Union(open.Keys))
        {
            var severity = judged.GetValueOrDefault(key);
            var verdict = new RuleVerdict(
                AlertRules.NewIssue,
                key.Environment,
                new AlertSubject(AlertBlockKind.Service, key.Service, key.Part),
                severity,
                severity switch
                {
                    AlertSeverity.Warning => 2,
                    AlertSeverity.Caution => 1,
                    _ => 0,
                },
                1,
                IssueRule.Window);

            await transitions.ApplyAsync(verdict, open.GetValueOrDefault(key), now, cancellationToken);
        }
    }

    private sealed record Key(string? Environment, string Service, string Part);
}
