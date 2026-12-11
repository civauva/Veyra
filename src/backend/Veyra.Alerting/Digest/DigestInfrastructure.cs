using Veyra.Core.Metrics.Health;

namespace Veyra.Alerting.Digest;

/// <summary>
/// The digest's Hosts and databases part (VEY-123): the disks that are nearly full or filling, and the databases whose
/// last full backup is old, as they stand at the week's end.
/// </summary>
/// <param name="Disks">The disks, the soonest full first.</param>
/// <param name="Backups">The old backups, the oldest first.</param>
internal sealed record DigestInfrastructure(IReadOnlyList<DiskHealth> Disks, IReadOnlyList<DigestBackup> Backups)
{
    /// <summary>What the database servers waited on most over the week, the longest first.</summary>
    public IReadOnlyList<DatabaseWaits> Waits { get; init; } = [];
}
