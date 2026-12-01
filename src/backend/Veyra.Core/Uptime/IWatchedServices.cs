namespace Veyra.Core.Uptime;

/// <summary>
/// Tells the Agents module which hosts have a Windows service checked (ADR 0049), so only their agents read the
/// Service Control Manager's events. The Uptime module implements it.
/// </summary>
public interface IWatchedServices
{
    /// <summary>Lists the hosts with at least one Windows service check that is switched on.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The hosts' names, in lower case, each once.</returns>
    Task<IReadOnlyList<string>> ListHostsAsync(CancellationToken cancellationToken);
}
