using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Tests.Jobs;

/// <summary>How jobs ended, as the Storage module would read them, without a database, for the job rule's tests.</summary>
internal sealed class FakeJobOutcomes : IJobOutcomes
{
    /// <summary>The outcomes every read answers with, of the source it asks for.</summary>
    public List<JobOutcome> Outcomes { get; } = [];

    /// <summary>The queries asked, in order.</summary>
    public List<JobOutcomeQuery> Queries { get; } = [];

    /// <summary>Adds a traced job whose newest finished runs had these statuses.</summary>
    /// <param name="service">The service that runs it.</param>
    /// <param name="name">The job's name.</param>
    /// <param name="latest">The statuses of its newest finished runs, newest first.</param>
    /// <param name="environment">Its environment.</param>
    /// <param name="ran">Whether it ran at all in the 30 days.</param>
    public void Traced(
        string service,
        string name,
        JobRunStatus[] latest,
        string? environment = "production",
        bool ran = true) =>
        Outcomes.Add(new JobOutcome(Job(service, name, environment), latest, ran));

    /// <summary>A traced job's key.</summary>
    /// <param name="service">The service that runs it.</param>
    /// <param name="name">The job's name.</param>
    /// <param name="environment">Its environment.</param>
    /// <returns>The key.</returns>
    public static JobKey Job(string service, string name, string? environment = "production") => new(
        JobSource.Trace,
        environment,
        new TelemetryBlock(AlertBlockKind.Service, service),
        name);

    /// <inheritdoc />
    public Task<IReadOnlyList<JobOutcome>> ListAsync(JobOutcomeQuery query, CancellationToken cancellationToken)
    {
        Queries.Add(query);

        return Task.FromResult<IReadOnlyList<JobOutcome>>(
            [.. Outcomes.Where(outcome => outcome.Job.Source == query.Source)]);
    }
}
