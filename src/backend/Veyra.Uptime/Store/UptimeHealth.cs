using Veyra.Core.Uptime;

namespace Veyra.Uptime.Store;

/// <summary>
/// Offers the checks to the other modules (ADR 0049): their states to the alert rules, and the hosts with a Windows
/// service checked to the agents' configuration.
/// </summary>
/// <param name="store">The checks.</param>
internal sealed class UptimeHealth(CheckStore store) : IUptimeHealth, IWatchedServices
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<CheckHealth>> ListAsync(CancellationToken cancellationToken)
    {
        var checks = await store.ListAsync(new CheckListQuery(null, null, null), cancellationToken);

        return checks
            .Select(check => new CheckHealth(
                check.Id,
                check.Settings.Environment,
                check.Settings.Name,
                check.Settings.Kind,
                check.Settings.Service is { } service ? $"{service} on {check.Settings.Target}" : check.Settings.Target,
                check.State,
                check.Since,
                check.LastDetail,
                check.CertificateExpiresAt,
                check.Settings.OnMap,
                check.Settings.Watches))
            .ToList();
    }

    /// <inheritdoc />
    public Task<IReadOnlyList<string>> ListHostsAsync(CancellationToken cancellationToken) =>
        store.ListWatchedHostsAsync(cancellationToken);
}
