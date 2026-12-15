using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Core.Things;

namespace Veyra.Alerting.Assistant;

/// <summary>
/// The built-in rules that watch each kind of thing, whose limits the Assistant reads its figures against (ADR 0070).
/// Rules on log queries watch logs, not a thing, and are left out.
/// </summary>
internal static class ThingRules
{
    private static readonly IReadOnlyList<string> _database =
    [
        AlertRules.NotReporting,
        AlertRules.DatabaseBlocking,
        AlertRules.DatabaseDeadlocks,
        AlertRules.DatabaseLongQuery,
        AlertRules.DatabaseBackupAge,
        AlertRules.DatabaseAgentJob,
        AlertRules.DatabaseConnections,
        AlertRules.DatabaseWraparound,
        .. RuleCatalog.All.Select(rule => rule.Id),
    ];

    /// <summary>The rules that watch things of a kind. Pure.</summary>
    /// <param name="kind">One of the <see cref="ThingKinds"/>.</param>
    /// <returns>The rules, in the order screens list them; none for a kind no built-in rule watches.</returns>
    public static IReadOnlyList<string> Of(string kind) => kind switch
    {
        ThingKinds.Database => _database,
        ThingKinds.Host => [AlertRules.NotReporting, AlertRules.DiskSpace, AlertRules.DiskFilling, AlertRules.AgentLoss, AlertRules.AgentOutdated],
        ThingKinds.Container => [AlertRules.ContainerRestarts, AlertRules.ContainerMemory],
        ThingKinds.Service =>
        [
            AlertRules.ErrorRate,
            AlertRules.LatencyP95,
            AlertRules.NewIssue,
            AlertRules.NPlusOne,
        ],
        ThingKinds.Job => [AlertRules.JobFailed],
        ThingKinds.Check => [AlertRules.UptimeDown, AlertRules.CertificateExpiry],
        _ => [],
    };
}
