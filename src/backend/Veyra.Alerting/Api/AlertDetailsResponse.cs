using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Api;

/// <summary>
/// One alert with its history and the measure of its rule: the error rate and the most frequent errors, a disk's use
/// with its forecast, or a service's latency with its slowest routes (ADR 0012).
/// </summary>
/// <param name="Id">The alert's ID.</param>
/// <param name="Rule">The rule that raised it, for example <c>error-rate</c> or <c>disk-filling</c>.</param>
/// <param name="Environment">The environment, if the sender named one.</param>
/// <param name="Block">What it is about: a service or a host, and the part of it.</param>
/// <param name="Service">The service, for service alerts; <see langword="null"/> for host alerts.</param>
/// <param name="Severity">The severity it has now, or had last when resolved.</param>
/// <param name="Worst">The highest severity it ever had.</param>
/// <param name="Value">The latest measurement, in the rule's unit.</param>
/// <param name="Peak">The worst measurement: the highest, or for days until full the lowest.</param>
/// <param name="PeakAt">When the peak was measured; unknown for alerts opened before Veyra recorded it.</param>
/// <param name="Threshold">The threshold of the current severity.</param>
/// <param name="AdviceThreshold">
/// The rule's advice threshold as configured now; <see langword="null"/> when it raises no advice (ADR 0061).
/// </param>
/// <param name="WarningThreshold">
/// The rule's warning threshold as configured now; <see langword="null"/> when it raises no warning.
/// </param>
/// <param name="CriticalThreshold">
/// The rule's critical threshold as configured now; <see langword="null"/> when it raises no critical alert.
/// </param>
/// <param name="ClearThreshold">Where an alert at the rule's lowest level ends, as configured now.</param>
/// <param name="LowerIsWorse">Whether a lower measurement is worse, as for days until full.</param>
/// <param name="WindowSeconds">The rule's measuring window.</param>
/// <param name="MinimumRecords">
/// For the error-rate rule, the fewest records in the window before it judges a service; otherwise null.
/// </param>
/// <param name="MinimumRequests">
/// For the latency rule, the fewest requests in the window before it judges a service; otherwise null.
/// </param>
/// <param name="OpenedAt">When it opened.</param>
/// <param name="UpdatedAt">When it was last measured.</param>
/// <param name="ResolvedAt">When it resolved; <see langword="null"/> while open.</param>
/// <param name="Events">What happened, oldest first, each with the notifications it caused.</param>
/// <param name="Series">For the error-rate rule, the error rate around the alert; otherwise null.</param>
/// <param name="TopErrors">
/// For the error-rate rule, the service's most frequent error messages while it was open; otherwise empty.
/// </param>
/// <param name="Disk">For the disk rules, the disk's use and the host's other disks; otherwise null.</param>
/// <param name="Latency">For the latency rule, the request durations and the slowest routes; otherwise null.</param>
/// <param name="ServerErrors">
/// For a database server's severe error, memory error, and failed login rules, the errors they counted from 15
/// minutes before the alert opened to its end, newest first; otherwise null (VEY-61).
/// </param>
/// <param name="IncidentId">The incident the alert belongs to (ADR 0026); <see langword="null"/> for none.</param>
/// <param name="IncidentKey">That incident's key, such as <c>INC-42</c>.</param>
/// <param name="Memory">
/// What Veyra saw of the machine and SQL Server's memory, for a low-memory alert (VEY-106); otherwise
/// <see langword="null"/>.
/// </param>
/// <param name="JobId">
/// For a failed traced job, the job's ID, as the Jobs list gives it, so the alert opens the job's own page (ADR 0059);
/// otherwise <see langword="null"/>.
/// </param>
/// <param name="LogRule">
/// For an alert on a log query, its rule and the lines it matched around the alert (ADR 0060); otherwise
/// <see langword="null"/>.
/// </param>
/// <param name="Silence">
/// For a server or host that stopped reporting, why, as the Veyra agent tells it (VEY-249); otherwise
/// <see langword="null"/>.
/// </param>
public sealed record AlertDetailsResponse(
    Guid Id,
    string Rule,
    string? Environment,
    AlertBlockResponse Block,
    string? Service,
    AlertSeverity Severity,
    AlertSeverity Worst,
    double Value,
    double Peak,
    DateTimeOffset? PeakAt,
    double Threshold,
    double? AdviceThreshold,
    double? WarningThreshold,
    double? CriticalThreshold,
    double ClearThreshold,
    bool LowerIsWorse,
    int WindowSeconds,
    int? MinimumRecords,
    int? MinimumRequests,
    DateTimeOffset OpenedAt,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? ResolvedAt,
    IReadOnlyList<AlertEventResponse> Events,
    AlertSeriesResponse? Series,
    IReadOnlyList<LogMessageGroup> TopErrors,
    DiskDetailsResponse? Disk,
    LatencyDetailsResponse? Latency,
    IReadOnlyList<ServerErrorResponse>? ServerErrors = null,
    Guid? IncidentId = null,
    string? IncidentKey = null,
    MemoryDetailsResponse? Memory = null,
    string? JobId = null,
    LogRuleDetailsResponse? LogRule = null,
    SilenceDetailsResponse? Silence = null)
{
    /// <summary>
    /// The details as a person may see them (ADR 0047): the top errors are log message bodies, and SQL Server's error
    /// messages quote statements, so each is the marker when the person's teams hide that kind.
    /// </summary>
    /// <param name="access">The person's access.</param>
    /// <returns>The details, masked.</returns>
    internal AlertDetailsResponse Hide(CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(access);

        return this with
        {
            TopErrors =
            [
                .. TopErrors.Select(error => error with
                {
                    Message = SensitiveData.Text(error.Message, access.ShowLogBodies),
                }),
            ],
            ServerErrors = ServerErrors?
                .Select(error => error with { Message = SensitiveData.Text(error.Message, access.ShowSqlText) })
                .ToList(),
        };
    }

    /// <summary>
    /// The channels the alert told, each once, in the order they were first told, for its facts and its timeline
    /// (VEY-68).
    /// </summary>
    public IReadOnlyList<ToldChannelResponse> Told =>
    [
        .. Events
            .SelectMany(change => change.Deliveries)
            .DistinctBy(delivery => delivery.ChannelId)
            .Select(delivery => new ToldChannelResponse(delivery.ChannelId, delivery.ChannelName)),
    ];
}
