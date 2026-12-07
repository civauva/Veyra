using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Things;
using Veyra.Core.Uptime;
using Veyra.Query.Home;
using Veyra.Query.Jobs;
using Veyra.Query.Resources;
using Veyra.Query.Resources.Api;
using Veyra.Query.Things;

namespace Veyra.Query.Overview;

/// <summary>
/// The thing a red or amber figure opens (ADR 0058): the worst thing behind it, never a list. Each is worked out from
/// the whole list the figure counts, so it does not depend on which tiles the board has or how many rows they show.
/// Pure; tested without a database.
/// </summary>
internal static class OverviewTargets
{
    /// <summary>
    /// The worst service: the first, in the list's order, with a critical alert open; else with a warning.
    /// </summary>
    /// <param name="services">The whole Services list, in its order.</param>
    /// <returns>The service with its environment, or null when every service is healthy.</returns>
    public static ThingId? WorstService(IReadOnlyList<ServiceItemResponse> services)
    {
        ArgumentNullException.ThrowIfNull(services);

        var worst = services.FirstOrDefault(service => service.Health == BlockHealth.Critical)
            ?? services.FirstOrDefault(service => service.Health == BlockHealth.Warning);

        return worst is null ? null : ServiceOf(worst);
    }

    /// <summary>The first silent host. The figure counts hosts only, so a silent container is not it.</summary>
    /// <param name="hosts">The Hosts and containers list, in its order.</param>
    /// <returns>The host, or null when every host reports.</returns>
    public static ThingId? SilentHost(IReadOnlyList<HostItemResponse> hosts)
    {
        ArgumentNullException.ThrowIfNull(hosts);

        var silent = hosts.FirstOrDefault(host => host.Silent && host.Kind == HostListBuilder.HostKind);

        return silent is null ? null : new ThingId(ThingKinds.Host, "", silent.Name);
    }

    /// <summary>
    /// The service with the most errors: the most requests answered with a server error per minute, then the highest
    /// share.
    /// </summary>
    /// <param name="services">The whole Services list.</param>
    /// <returns>The service with its environment, or null when no service answered with an error.</returns>
    public static ThingId? MostErrors(IReadOnlyList<ServiceItemResponse> services)
    {
        ArgumentNullException.ThrowIfNull(services);

        var erring = services
            .Where(service => service.ErrorRatio > 0)
            .OrderByDescending(service => service.ErrorRatio!.Value * (service.RequestsPerMinute ?? 0))
            .ThenByDescending(service => service.ErrorRatio)
            .FirstOrDefault();

        return erring is null ? null : ServiceOf(erring);
    }

    /// <summary>
    /// The latest failed job: of the jobs with a failed run in the window, those whose last run failed first, then the
    /// latest.
    /// </summary>
    /// <param name="jobs">Every job with runs in the window.</param>
    /// <returns>The job by its ID, or null when no run failed.</returns>
    public static ThingId? FailedJob(IReadOnlyCollection<JobEntry> jobs)
    {
        ArgumentNullException.ThrowIfNull(jobs);

        var failed = jobs
            .Where(entry => entry.Summary is { Failed: > 0 })
            .OrderBy(entry => entry.Summary!.LastRun.Status != JobRunStatus.Failed)
            .ThenByDescending(entry => entry.Summary!.LastRun.StartedAt)
            .FirstOrDefault();

        return failed is null
            ? null
            : new ThingId(ThingKinds.Job, failed.Job.Environment ?? "", JobIds.Encode(failed.Job));
    }

    /// <summary>
    /// The thing of the worst open alert, ordered as the bell numbers them: critical alerts first, then the first to
    /// open. An alert whose thing has no page is passed over.
    /// </summary>
    /// <param name="open">The alerts open now that the person sees.</param>
    /// <param name="checks">The uptime checks, which name a check by its ID.</param>
    /// <returns>The thing, or null when no open alert is about one.</returns>
    public static ThingId? WorstAlert(IReadOnlyList<AlertState> open, IReadOnlyList<CheckHealth> checks)
    {
        ArgumentNullException.ThrowIfNull(open);
        ArgumentNullException.ThrowIfNull(checks);

        return open
            .OrderByDescending(alert => alert.Severity)
            .ThenBy(alert => alert.OpenedAt)
            .ThenBy(alert => alert.Subject.Name, StringComparer.Ordinal)
            .ThenBy(alert => alert.Subject.Part, StringComparer.Ordinal)
            .Select(alert => ThingOfAlert.IdOf(alert, checks))
            .FirstOrDefault(thing => thing is not null);
    }

    private static ThingId ServiceOf(ServiceItemResponse service) =>
        new(ThingKinds.Service, service.Environment ?? "", service.Name);
}
