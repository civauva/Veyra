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
    /// <param name="environment">Only this environment, or every one.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The calls.</returns>
    Task<IReadOnlyList<CallCount>> ListAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        string? environment,
        CancellationToken cancellationToken);
}
