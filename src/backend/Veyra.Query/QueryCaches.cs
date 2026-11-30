using Veyra.Core.Maintenance;
using Veyra.Query.Home;
using Veyra.Query.Incidents;
using Veyra.Query.Metrics;

namespace Veyra.Query;

/// <summary>
/// Forgets what the Query module keeps in memory of the telemetry it read, when an Admin clears all telemetry
/// (VEY-59): the home's shared snapshots and the expected load from its history, the blocks that run on each host, and
/// the plan regressions per database server. Storage has deleted the rows by then, so the next reads find them gone
/// instead of showing them for up to an hour.
/// </summary>
/// <param name="homes">The shared home snapshots.</param>
/// <param name="builder">Builds them, and keeps the expected load per hour.</param>
/// <param name="relations">Which blocks run on which hosts.</param>
/// <param name="health">Judges metrics, and keeps the plan regressions per server.</param>
internal sealed class QueryCaches(
    SharedHomeSnapshots homes,
    HomeSnapshotBuilder builder,
    BlockRelations relations,
    MetricHealth health) : ITelemetryClearer
{
    /// <inheritdoc />
    public Task ClearAsync(CancellationToken cancellationToken)
    {
        builder.Forget();
        homes.Forget();
        relations.Forget();
        health.Forget();

        return Task.CompletedTask;
    }
}
