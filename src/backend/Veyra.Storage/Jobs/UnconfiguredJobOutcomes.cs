using Veyra.Core.Jobs;

namespace Veyra.Storage.Jobs;

/// <summary>
/// Stands in for <see cref="JobOutcomeStore"/> when no database is configured, so the modules can start; every use
/// fails with a message that says what to set.
/// </summary>
internal sealed class UnconfiguredJobOutcomes : IJobOutcomes
{
    /// <inheritdoc />
    public Task<IReadOnlyList<JobOutcome>> ListAsync(JobOutcomeQuery query, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);
}
