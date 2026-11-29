using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.AgentLoss;

/// <summary>
/// Runs the rule for a Veyra agent losing telemetry once over every host (ADR 0032): reads the agents' own warnings of
/// the last ten minutes, and opens, keeps, or closes each host's alert. People then need not read the agent's log.
/// </summary>
/// <param name="logs">The stored logs, where the agents' own lines land.</param>
/// <param name="store">Where alerts are kept.</param>
/// <param name="transitions">Applies the rule's verdicts to the alerts.</param>
/// <param name="options">The Alerting settings with the rule's switch.</param>
/// <param name="clock">The clock that sets the window's end and the alert times.</param>
internal sealed class AgentLossEvaluator(
    ILogSearch logs,
    AlertStore store,
    AlertTransitions transitions,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock)
{
    // Far more than a host's agent writes in ten minutes; a count past it is still a loss.
    private const int _maxLines = 500;

    /// <summary>Evaluates the rule as of now.</summary>
    /// <param name="cancellationToken">Cancels the evaluation.</param>
    /// <returns>A task that completes when every alert is up to date.</returns>
    public async Task EvaluateAsync(CancellationToken cancellationToken)
    {
        if (!options.CurrentValue.AgentLoss.Enabled)
        {
            return;
        }

        var now = clock.GetUtcNow();
        var losses = new Dictionary<HostKey, HashSet<long>>();

        // One search a phrase: each finds its few lines through the agent's service and the window, so the agent's
        // other warnings, such as a server it cannot log in to, never crowd them out.
        foreach (var (phrase, _) in AgentLossRule.Signals)
        {
            var page = await logs.SearchAsync(
                new LogQuery(
                    now - AgentLossRule.Window,
                    now,
                    LogSeverity.Warning,
                    [AgentTelemetry.Service],
                    null,
                    null,
                    _maxLines,
                    null,
                    Phrases: [phrase]),
                cancellationToken);

            foreach (var item in page.Items)
            {
                var record = item.Record;
                var host = record.HostName ?? record.ResourceAttributes.GetValueOrDefault("host.name");

                if (host is not null && AgentLossRule.CauseOf(record.Body) is not null)
                {
                    // By the line's id, so a line that two phrases find counts once.
                    var key = new HostKey(record.Environment, host);
                    losses.TryAdd(key, []);
                    losses[key].Add(item.Id);
                }
            }
        }

        var open = (await store.ListOpenAsync(AlertRules.AgentLoss, cancellationToken))
            .Where(alert => alert.Subject.Kind == AlertBlockKind.Host)
            .ToDictionary(alert => new HostKey(alert.Environment, alert.Subject.Name));

        // A host with an open alert and no loss in the window is judged too, so its alert closes.
        foreach (var key in losses.Keys.Union(open.Keys))
        {
            var count = losses.GetValueOrDefault(key)?.Count ?? 0;
            var verdict = new RuleVerdict(
                AlertRules.AgentLoss,
                key.Environment,
                AlertSubject.Host(key.Host),
                AgentLossRule.Evaluate(count),
                count,
                1,
                AgentLossRule.Window);

            await transitions.ApplyAsync(verdict, open.GetValueOrDefault(key), now, cancellationToken);
        }
    }

    private sealed record HostKey(string? Environment, string Host);
}
