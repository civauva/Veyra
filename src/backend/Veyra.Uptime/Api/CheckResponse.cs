using Veyra.Core.Uptime;
using Veyra.Uptime.Store;

namespace Veyra.Uptime.Api;

/// <summary>An uptime check: what it checks, where it stands, and its uptime over the range asked for.</summary>
/// <param name="Id">The check's ID.</param>
/// <param name="BlockId">Its block, <c>check:{environment}/{name}</c>, as alerts and the home name it.</param>
/// <param name="Environment">The environment it belongs to.</param>
/// <param name="Name">Its name.</param>
/// <param name="Kind"><c>http</c>, <c>tcp</c>, <c>dns</c>, <c>ping</c>, or <c>windows-service</c>.</param>
/// <param name="Target">A URL, a host and port, a name, a host, or the host a Windows service runs on.</param>
/// <param name="Service">The Windows service; null for the other kinds.</param>
/// <param name="ExpectStatus">The HTTP statuses that count as up; null for the other kinds.</param>
/// <param name="Keyword">Text an HTTP answer must hold; null for none.</param>
/// <param name="ExpectAddress">The address a DNS name must resolve to; null for any.</param>
/// <param name="IntervalSeconds">Seconds between runs.</param>
/// <param name="TimeoutSeconds">Seconds a run may take.</param>
/// <param name="FailuresToDown">Failures in a row that make it down.</param>
/// <param name="Enabled">Whether it runs.</param>
/// <param name="OnMap">Whether it is a block of the topology map.</param>
/// <param name="Watches">The service or host it watches; null for neither. A Windows service watches its host.</param>
/// <param name="State"><c>waiting</c>, <c>up</c>, <c>down</c>, or <c>paused</c>.</param>
/// <param name="Since">Since when it has been in that state; null while waiting.</param>
/// <param name="Failures">Failures in a row since its last success.</param>
/// <param name="LastRunAt">When it last ran, or when its service last sent an event.</param>
/// <param name="LastMs">How long its target took to answer last time, in milliseconds.</param>
/// <param name="LastDetail">What its last run found wrong or answered, or what its service last did.</param>
/// <param name="CertificateExpiresAt">When its HTTPS server's certificate expires; null when unknown.</param>
/// <param name="Uptime">The share of the range it was not down, from 0 to 1; null when added after the range.</param>
/// <param name="CreatedAt">When it was added.</param>
/// <param name="CreatedBy">Who added it.</param>
/// <param name="UpdatedAt">When it was last changed.</param>
/// <param name="UpdatedBy">Who last changed it.</param>
public sealed record CheckResponse(
    Guid Id,
    string BlockId,
    string Environment,
    string Name,
    string Kind,
    string Target,
    string? Service,
    string? ExpectStatus,
    string? Keyword,
    string? ExpectAddress,
    int IntervalSeconds,
    int TimeoutSeconds,
    int FailuresToDown,
    bool Enabled,
    bool OnMap,
    CheckWatches? Watches,
    string State,
    DateTimeOffset? Since,
    int Failures,
    DateTimeOffset? LastRunAt,
    int? LastMs,
    string? LastDetail,
    DateTimeOffset? CertificateExpiresAt,
    double? Uptime,
    DateTimeOffset CreatedAt,
    string CreatedBy,
    DateTimeOffset UpdatedAt,
    string UpdatedBy)
{
    /// <summary>Spells a state as the API does.</summary>
    /// <param name="state">The state.</param>
    /// <returns><c>waiting</c>, <c>up</c>, <c>down</c>, or <c>paused</c>.</returns>
    public static string StateName(UptimeState state) => state.ToString().ToLowerInvariant();

    internal static CheckResponse From(CheckRow check, double? uptime)
    {
        var settings = check.Settings;

        return new CheckResponse(
            check.Id,
            $"check:{settings.Environment}/{settings.Name}",
            settings.Environment,
            settings.Name,
            settings.Kind,
            settings.Target,
            settings.Service,
            settings.ExpectStatus,
            settings.Keyword,
            settings.ExpectAddress,
            settings.IntervalSeconds,
            settings.TimeoutSeconds,
            settings.FailuresToDown,
            settings.Enabled,
            settings.OnMap,
            settings.Watches,
            StateName(check.State),
            check.Since,
            check.Failures,
            check.LastRunAt,
            check.LastMs,
            check.LastDetail,
            check.CertificateExpiresAt,
            uptime,
            check.CreatedAt,
            check.CreatedBy,
            check.UpdatedAt,
            check.UpdatedBy);
    }
}
