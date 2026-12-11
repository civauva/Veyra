using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>Which area an alert belongs to (ADR 0065). Pure.</summary>
internal static class AlertAreas
{
    // Rules whose area is not their block's: jobs run on services and database servers, uptime is about checks, and
    // an agent's lost telemetry is Veyra's own matter, though it is reported on the agent's host. A SQL Agent job that
    // overruns or did not start is as much a job's alert as one that failed.
    private static readonly Dictionary<string, AlertArea> _byRule = new(StringComparer.Ordinal)
    {
        [AlertRules.JobFailed] = AlertArea.Jobs,
        [AlertRules.DatabaseAgentJob] = AlertArea.Jobs,
        ["db-job-overrun"] = AlertArea.Jobs,
        ["db-job-late"] = AlertArea.Jobs,
        [AlertRules.UptimeDown] = AlertArea.Uptime,
        [AlertRules.CertificateExpiry] = AlertArea.Uptime,
        [AlertRules.AgentLoss] = AlertArea.Veyra,
        [AlertRules.AgentOutdated] = AlertArea.Veyra,
    };

    /// <summary>Every area, in the order the Notifications screen lists them.</summary>
    public static IReadOnlyList<AlertArea> All { get; } = Enum.GetValues<AlertArea>();

    /// <summary>The area of an alert.</summary>
    /// <param name="rule">The alert's rule.</param>
    /// <param name="kind">The kind of block it is about.</param>
    /// <returns>The rule's own area, or its block kind's.</returns>
    public static AlertArea Of(string rule, AlertBlockKind kind) =>
        _byRule.TryGetValue(rule, out var area)
            ? area
            : kind switch
            {
                AlertBlockKind.Host => AlertArea.Hosts,
                AlertBlockKind.Database => AlertArea.Databases,
                AlertBlockKind.Container => AlertArea.Containers,
                AlertBlockKind.Check => AlertArea.Uptime,
                _ => AlertArea.Services,
            };

    /// <summary>Reads an area by its name, ignoring case; numbers are not names.</summary>
    /// <param name="name">The name, such as <c>Databases</c>.</param>
    /// <param name="area">The area, when the name is one.</param>
    /// <returns>Whether it is.</returns>
    public static bool TryParse(string? name, out AlertArea area)
    {
        foreach (var candidate in All)
        {
            if (string.Equals(name, candidate.ToString(), StringComparison.OrdinalIgnoreCase))
            {
                area = candidate;

                return true;
            }
        }

        area = default;

        return false;
    }
}
