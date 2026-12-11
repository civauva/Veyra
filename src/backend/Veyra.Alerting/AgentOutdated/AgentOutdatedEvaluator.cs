using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.AgentOutdated;

/// <summary>
/// Runs the rule for agents installed with an older Veyra (VEY-127): advice on the host of each agent a release or more
/// behind, so the Advice list and the host's page say which agents to update; it resolves once the agent is updated
/// or removed.
/// </summary>
/// <param name="store">Where alerts are kept.</param>
/// <param name="transitions">Applies the rule's verdicts to the alerts.</param>
/// <param name="options">The Alerting settings with the rule's switch.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="agents">The agents, from the Agents module; without it the rule has nothing to judge.</param>
internal sealed class AgentOutdatedEvaluator(
    AlertStore store,
    AlertTransitions transitions,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    IAgentStatuses? agents = null)
{
    /// <summary>Evaluates the rule as of now.</summary>
    /// <param name="cancellationToken">Cancels the evaluation.</param>
    /// <returns>A task that completes when every alert is up to date.</returns>
    public async Task EvaluateAsync(CancellationToken cancellationToken)
    {
        if (agents is null || !options.CurrentValue.AgentOutdated.Enabled)
        {
            return;
        }

        var now = clock.GetUtcNow();
        var open = (await store.ListOpenAsync(AlertRules.AgentOutdated, cancellationToken))
            .Where(alert => alert.Subject.Kind == AlertBlockKind.Host)
            .ToDictionary(alert => alert.Subject.Name, StringComparer.Ordinal);
        var judged = new HashSet<string>(StringComparer.Ordinal);

        // One advice a host: two agents that report the same machine are judged by the one furthest behind. An agent
        // that never said where it runs never said its version either.
        var hosts = (await agents.ListAsync(cancellationToken))
            .Where(agent => agent.HostName is not null)
            .GroupBy(agent => agent.HostName!, StringComparer.Ordinal)
            .Select(host => (Host: host.Key, Behind: host.Max(agent => agent.ReleasesBehind)));

        foreach (var (host, behind) in hosts)
        {
            var severity = AgentOutdatedRule.Evaluate(behind);

            judged.Add(host);

            if (severity is null && !open.ContainsKey(host))
            {
                continue;
            }

            var verdict = new RuleVerdict(
                AlertRules.AgentOutdated,
                null,
                AlertSubject.Host(host),
                severity,
                severity is null ? null : behind,
                1,
                AgentOutdatedRule.Window);

            await transitions.ApplyAsync(verdict, open.GetValueOrDefault(host), now, cancellationToken);
        }

        // An agent removed, or moved to another machine, while its advice was open resolves it.
        foreach (var (_, alert) in open.Where(pair => !judged.Contains(pair.Key)))
        {
            var verdict = new RuleVerdict(
                AlertRules.AgentOutdated,
                alert.Environment,
                alert.Subject,
                null,
                null,
                1,
                AgentOutdatedRule.Window);

            await transitions.ApplyAsync(verdict, alert, now, cancellationToken);
        }
    }
}
