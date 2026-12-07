using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Core.LogRules;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// Checks every alert rule on a log query (ADR 0060 section 5) from the lines the log writer counted for it, never from
/// the records: one read of the count table for all rules, however many lines arrive.
/// </summary>
/// <remarks>
/// A rule on too many lines alerts when its window holds more than its count. A rule on too few alerts when it holds
/// fewer, but only once a whole window has been counted under the current version of its query, so a new or changed
/// rule does not alert on the lines it has not seen. An alert whose rule was switched off, deleted, or broken, or
/// whose rule now looks at another thing, resolves.
/// </remarks>
/// <param name="book">The rules, read again before every check.</param>
/// <param name="counts">The lines each rule matched.</param>
/// <param name="store">The open alerts.</param>
/// <param name="transitions">Opens, raises, eases, and resolves alerts as the built-in rules' are.</param>
/// <param name="clock">The time of the check.</param>
internal sealed class LogRuleEvaluator(
    LogRuleBook book,
    ILogRuleCounts counts,
    AlertStore store,
    AlertTransitions transitions,
    TimeProvider clock)
{
    /// <summary>Checks every rule once.</summary>
    /// <param name="cancellationToken">Cancels the check.</param>
    /// <returns>A task that completes when every rule's alert is up to date.</returns>
    public async Task EvaluateAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var rules = (await book.RefreshAsync(cancellationToken))
            .Where(state => state.Checked)
            .Select(state => state.Rule)
            .ToList();
        var open = await store.ListOpenOfLogRulesAsync(cancellationToken);
        var lines = rules.Count == 0
            ? new Dictionary<Guid, long>()
            : await counts.SumAsync(
                rules.Select(rule => new LogRuleWindow(rule.Id, rule.Version, rule.Window)).ToList(),
                now,
                cancellationToken);
        var judged = new HashSet<Guid>();

        foreach (var rule in rules)
        {
            var current = open.FirstOrDefault(alert => Belongs(alert, rule));

            if (current is not null)
            {
                judged.Add(current.Id);
            }

            // Too few lines means nothing until a whole window was counted under this version of the query.
            if (rule.Comparison == LogRuleComparison.Below && now - rule.VersionSince < rule.Window)
            {
                continue;
            }

            var count = lines.GetValueOrDefault(rule.Id);
            var passed = rule.Comparison == LogRuleComparison.Above ? count > rule.Threshold : count < rule.Threshold;

            await transitions.ApplyAsync(
                new RuleVerdict(
                    rule.Key,
                    rule.Environment,
                    rule.Subject,
                    passed ? rule.Severity : null,
                    count,
                    rule.Threshold,
                    rule.Window),
                current,
                now,
                cancellationToken);
        }

        foreach (var orphan in open.Where(alert => !judged.Contains(alert.Id)))
        {
            await transitions.ApplyAsync(
                new RuleVerdict(
                    orphan.Rule,
                    orphan.Environment,
                    orphan.Subject,
                    null,
                    null,
                    orphan.Threshold,
                    orphan.Window),
                orphan,
                now,
                cancellationToken);
        }
    }

    private static bool Belongs(AlertState alert, LogRule rule) =>
        alert.Rule == rule.Key
        && alert.Environment == rule.Environment
        && alert.Subject == rule.Subject;
}
