namespace Veyra.Core.Uptime;

/// <summary>
/// Reads the uptime checks for the alert rules (ADR 0049). The Uptime module implements it, so Alerting reads checks
/// without referencing that module.
/// </summary>
public interface IUptimeHealth
{
    /// <summary>Lists every check, switched off ones included, so their alerts can resolve.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The checks with their states.</returns>
    Task<IReadOnlyList<CheckHealth>> ListAsync(CancellationToken cancellationToken);
}
