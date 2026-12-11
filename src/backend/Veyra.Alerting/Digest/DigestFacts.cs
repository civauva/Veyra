using Veyra.Alerting.Issues;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics.Health;

namespace Veyra.Alerting.Digest;

/// <summary>What Veyra counted over a week, for the digest's words. A block switched off is null.</summary>
/// <param name="Week">The week.</param>
/// <param name="Alerts">The alerts per environment, busiest first.</param>
/// <param name="LongestOpen">The alerts still open at the week's end, longest open first, at most three.</param>
/// <param name="Jobs">Each job's runs over the week.</param>
/// <param name="Usage">What Veyra keeps and received.</param>
/// <param name="Issues">The issues that began or came back over the week (VEY-123).</param>
/// <param name="Speed">The slowest services and the N+1s of the week (VEY-123).</param>
/// <param name="Infrastructure">The disks filling and the old backups at the week's end (VEY-123).</param>
internal sealed record DigestFacts(
    DigestWeek Week,
    IReadOnlyList<DigestAlertCount>? Alerts,
    IReadOnlyList<AlertState> LongestOpen,
    IReadOnlyList<JobSummary>? Jobs,
    DigestUsage? Usage,
    NewAndRegressedIssues? Issues = null,
    DigestSpeed? Speed = null,
    DigestInfrastructure? Infrastructure = null)
{
    /// <summary>
    /// The SQL Agent jobs that ran late in the week, for the Jobs part; <see langword="null"/> when it is switched
    /// off or the database servers cannot be read (VEY-123).
    /// </summary>
    public IReadOnlyList<LateAgentJob>? LateJobs { get; init; }
}
