namespace Veyra.Core.Alerts;

/// <summary>
/// Reads incidents (ADR 0026). The Alerting module implements it; the Query module reads the incident it gathers the
/// surrounding traces, logs, and metrics for, and the Overview groups the alerts of one incident into one line
/// (ADR 0058).
/// </summary>
public interface IIncidentReader
{
    /// <summary>Reads one incident with its alerts.</summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The incident, or <see langword="null"/> when there is none with this ID.</returns>
    Task<IncidentState?> GetAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Tells which incident each alert of an incident that is not resolved belongs to.</summary>
    /// <remarks>Incidents that are not resolved are few, so the answer is small and quick to read.</remarks>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The incident's ID by the alert's ID.</returns>
    Task<IReadOnlyDictionary<Guid, Guid>> ListOpenMembersAsync(CancellationToken cancellationToken);
}
