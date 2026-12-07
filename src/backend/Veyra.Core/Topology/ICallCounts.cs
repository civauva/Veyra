namespace Veyra.Core.Topology;

/// <summary>
/// Reads the calls between services and what they call, counted per minute when spans are stored (VEY-125, ADR 0043).
/// The Storage module implements it; the Query module draws the topology from it.
/// </summary>
public interface ICallCounts
{
    /// <summary>Adds up the calls of a window, per caller, target kind, and target.</summary>
    /// <param name="windowStart">The start of the window.</param>
    /// <param name="windowEnd">The end of the window.</param>
    /// <param name="environments">Only these environments, or every one when null; none when empty.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The calls.</returns>
    Task<IReadOnlyList<CallCount>> ListAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken);

    /// <summary>
    /// Where each service ran (ADR 0068): the hosts its spans named since a time, with when they last named each.
    /// </summary>
    /// <param name="since">The earliest last sighting to include.</param>
    /// <param name="environments">Only these environments, or every one when null; none when empty.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>One row per environment, service, and host.</returns>
    Task<IReadOnlyList<ServiceHost>> ListHostsAsync(
        DateTimeOffset since,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken);
}
