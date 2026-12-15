using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;

namespace Veyra.Alerting.NotReporting;

/// <summary>
/// Runs the rule for database servers and hosts that stopped reporting (VEY-249): an alert on each that has sent no
/// figure for five minutes, with the reason the Veyra agent gives, and one alert on an agent's machine when the agent
/// itself stopped, not one on every server it reads. It also tells <see cref="SilentBlocks"/> what is silent, so the
/// other alerts of those blocks are held instead of closing.
/// </summary>
/// <param name="store">Where alerts are kept.</param>
/// <param name="transitions">Applies the rule's verdicts to the alerts.</param>
/// <param name="options">The Alerting settings with the rule's switch.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="silent">Receives what is silent, for the other rules' alerts.</param>
/// <param name="metrics">The inventory of blocks with when each last sent; without it the rule has nothing to judge.</param>
/// <param name="servers">The servers set up on Settings with their agents' reasons; none without the Agents module.</param>
internal sealed class NotReportingEvaluator(
    AlertStore store,
    AlertTransitions transitions,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    SilentBlocks silent,
    IMetricSearch? metrics = null,
    IDatabaseServerStatuses? servers = null)
{
    private static readonly AlertBlockKind[] _kinds = [AlertBlockKind.Host, AlertBlockKind.Database];

    /// <summary>Evaluates the rule as of now.</summary>
    /// <param name="cancellationToken">Cancels the evaluation.</param>
    /// <returns>A task that completes when every alert is up to date.</returns>
    public async Task EvaluateAsync(CancellationToken cancellationToken)
    {
        if (metrics is null || !options.CurrentValue.NotReporting.Enabled)
        {
            silent.Set([]);

            return;
        }

        var now = clock.GetUtcNow();
        var open = (await store.ListOpenAsync(AlertRules.NotReporting, cancellationToken))
            .ToDictionary(alert => (alert.Subject.Kind, alert.Subject.Name));

        // One entry a block: the same server in two environments, or a host with several, is one machine.
        var seen = (await metrics.ListBlocksAsync(_kinds, now, cancellationToken))
            .GroupBy(block => (block.Block.Kind, block.Block.Name))
            .ToDictionary(
                group => group.Key,
                group => (
                    LastSeen: group.Max(block => block.LastSeen),
                    FirstSeen: group.Min(block => block.FirstSeen),
                    Environment: group.Select(block => block.Environment).FirstOrDefault(name => name is not null)));
        var statuses = servers is null ? [] : await servers.ListAsync(cancellationToken);
        var candidates = new Dictionary<(AlertBlockKind, string), Candidate>();
        var carried = new List<((AlertBlockKind, string) Server, (AlertBlockKind, string) Host)>();

        foreach (var status in statuses)
        {
            var key = (AlertBlockKind.Database, status.Block.Name);
            var figures = seen.TryGetValue(key, out var found) ? found : default;

            // An agent that stopped is one alert on its machine, naming the servers it reads, not one on each.
            if (status.Reach == DatabaseServerReach.AgentOffline && status.AgentHost is { } host)
            {
                var hostKey = (AlertBlockKind.Host, host);
                var lastSeen = seen.TryGetValue(hostKey, out var machine) ? machine.LastSeen : status.AgentLastSeenAt;
                var known = candidates.TryGetValue(hostKey, out var before)
                    ? Min(before.KnownSince, status.AddedAt)
                    : machine.FirstSeen == default ? status.AddedAt : Min(machine.FirstSeen, status.AddedAt);

                candidates[hostKey] = new Candidate(
                    AlertSubject.Host(host),
                    machine.Environment ?? figures.Environment ?? status.Environment,
                    lastSeen,
                    known,
                    NotReportingCause.AgentStopped);
                carried.Add((key, hostKey));

                continue;
            }

            candidates[key] = new Candidate(
                AlertSubject.Database(status.Block.Name),
                status.Environment,
                figures == default ? null : figures.LastSeen,
                status.AddedAt,
                CauseOf(status.Reach));
        }

        // What no Settings entry covers: hosts, and servers read by a Collector of their own. Nothing says why.
        foreach (var (key, figures) in seen.Where(pair => !candidates.ContainsKey(pair.Key)))
        {
            if (carried.Any(pair => pair.Server == key))
            {
                continue;
            }

            candidates[key] = new Candidate(
                new AlertSubject(key.Kind, key.Name),
                figures.Environment,
                figures.LastSeen,
                figures.FirstSeen,
                NotReportingCause.NoFigures);
        }

        var silentNow = new HashSet<(AlertBlockKind, string)>();

        foreach (var (key, candidate) in candidates)
        {
            var current = open.GetValueOrDefault(key);
            var severity = NotReportingRule.Evaluate(
                candidate.LastSeen,
                candidate.KnownSince,
                candidate.Cause,
                current is not null,
                now);

            open.Remove(key);

            if (severity is null && current is null)
            {
                continue;
            }

            if (severity is not null)
            {
                silentNow.Add(key);
                silentNow.UnionWith(carried.Where(pair => pair.Host == key).Select(pair => pair.Server));
            }

            var verdict = new RuleVerdict(
                AlertRules.NotReporting,
                candidate.Environment,
                candidate.Subject,
                severity,
                NotReportingRule.MinutesSilent(candidate.LastSeen, candidate.KnownSince, now),
                NotReportingRule.OpenAfter.TotalMinutes,
                NotReportingRule.OpenAfter);

            await transitions.ApplyAsync(verdict, current, now, cancellationToken);
        }

        // A server removed from Settings, or a block retention forgot, resolves its alert.
        foreach (var alert in open.Values)
        {
            var verdict = new RuleVerdict(
                AlertRules.NotReporting,
                alert.Environment,
                alert.Subject,
                null,
                null,
                NotReportingRule.OpenAfter.TotalMinutes,
                NotReportingRule.OpenAfter);

            await transitions.ApplyAsync(verdict, alert, now, cancellationToken);
        }

        silent.Set(silentNow);
    }

    /// <summary>Says why a server set up on Settings is silent, from how far its agent gets with it.</summary>
    /// <param name="reach">How far the agent gets.</param>
    /// <returns>The cause.</returns>
    internal static NotReportingCause CauseOf(DatabaseServerReach reach) =>
        reach switch
        {
            DatabaseServerReach.Unreachable => NotReportingCause.Unreachable,
            DatabaseServerReach.AgentOffline => NotReportingCause.AgentStopped,
            DatabaseServerReach.AgentNotConnected => NotReportingCause.NotSetUp,
            DatabaseServerReach.LoginFailed
                or DatabaseServerReach.CertificateRejected
                or DatabaseServerReach.GrantMissing
                or DatabaseServerReach.ConfigurationFailed => NotReportingCause.Refused,
            _ => NotReportingCause.NoFigures,
        };

    private static DateTimeOffset Min(DateTimeOffset one, DateTimeOffset other) => one < other ? one : other;

    /// <summary>A block the rule judges.</summary>
    /// <param name="Subject">The alert's subject.</param>
    /// <param name="Environment">Its environment.</param>
    /// <param name="LastSeen">When its figures last arrived.</param>
    /// <param name="KnownSince">When Veyra first knew of it.</param>
    /// <param name="Cause">Why it is silent.</param>
    private sealed record Candidate(
        AlertSubject Subject,
        string? Environment,
        DateTimeOffset? LastSeen,
        DateTimeOffset KnownSince,
        NotReportingCause Cause);
}
