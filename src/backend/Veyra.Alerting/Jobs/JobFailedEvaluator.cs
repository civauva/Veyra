using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Jobs;

/// <summary>
/// Runs the rule for a traced job whose run failed (ADR 0059): reads the jobs that failed in the last day and the jobs
/// of its open alerts, and opens, keeps, or closes each job's alert from how its newest finished runs ended.
/// </summary>
/// <remarks>
/// <para>
/// The alert is about the job: its subject is the service that runs it, with the job's name as the part, as a SQL
/// Server Agent job's alert is its server's with the job's name (ADR 0018). A job's page and the Inventory find it
/// there (ADR 0058), and access (ADR 0047) and ignoring (ADR 0031) work by the service as for its other alerts.
/// </para>
/// <para>
/// A job without a finished run in the window keeps its alert as it is, as the metric rules keep the alert of a host
/// that stopped sending: nothing has shown it works again. A job without any run in 30 days has gone, and its alert
/// closes.
/// </para>
/// </remarks>
/// <param name="jobs">How the jobs ended, from the job runs the Storage module keeps (ADR 0027).</param>
/// <param name="store">Where alerts are kept.</param>
/// <param name="transitions">Applies the rule's verdicts to the alerts.</param>
/// <param name="options">The Alerting settings with the rule's switch and how many failures in a row open it.</param>
/// <param name="clock">The clock that sets the window's end and the alert times.</param>
internal sealed class JobFailedEvaluator(
    IJobOutcomes jobs,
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
        var settings = options.CurrentValue.JobFailed;

        if (!settings.Enabled)
        {
            return;
        }

        var now = clock.GetUtcNow();
        var failuresInARow = Math.Clamp(settings.FailuresInARow, 1, JobFailedOptions.MostFailuresInARow);
        var open = (await store.ListOpenAsync(AlertRules.JobFailed, cancellationToken))
            .Where(alert => alert.Subject.Part is not null)
            .GroupBy(alert => new Key(alert.Environment, alert.Subject))
            .ToDictionary(group => group.Key, group => group.First());

        // Only traced jobs: SQL Server Agent jobs have their own rule, db-agent-job (ADR 0018).
        var outcomes = await jobs.ListAsync(
            new JobOutcomeQuery(
                now - JobFailedRule.Window,
                now,
                JobSource.Trace,
                [.. open.Values.Select(JobOf)],
                failuresInARow,
                now - JobFailedRule.Vanished),
            cancellationToken);

        foreach (var outcome in outcomes)
        {
            var job = outcome.Job;
            var subject = new AlertSubject(job.Block.Kind, job.Block.Name, job.Name);
            var current = open.GetValueOrDefault(new Key(job.Environment, subject));

            if (JobFailedRule.Judge(outcome, failuresInARow, current is not null) is not { } judged)
            {
                continue;
            }

            var verdict = new RuleVerdict(
                AlertRules.JobFailed,
                job.Environment,
                subject,
                judged.Severity,
                judged.Value,
                1,
                JobFailedRule.Window);

            await transitions.ApplyAsync(verdict, current, now, cancellationToken);
        }
    }

    // The traced job an open alert is about: the service that runs it and the job's name.
    private static JobKey JobOf(AlertState alert) => new(
        JobSource.Trace,
        alert.Environment,
        new TelemetryBlock(alert.Subject.Kind, alert.Subject.Name),
        alert.Subject.Part!);

    private sealed record Key(string? Environment, AlertSubject Subject);
}
