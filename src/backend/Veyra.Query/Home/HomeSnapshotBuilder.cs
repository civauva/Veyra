using System.Collections.Concurrent;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Uptime;
using Veyra.Query.Things;

namespace Veyra.Query.Home;

/// <summary>
/// Builds the home snapshot from the stored logs, the open alerts, and the storage measurement.
/// </summary>
/// <remarks>
/// <para>
/// Health comes only from alerts (ADR 0007): a service with many errors but no open alert is not lit. The numbers
/// beside it are shown, but the colour waits for the rule.
/// </para>
/// <para>
/// The seven-day history behind the expected load is read once per hour and environment and kept in memory, because
/// it changes only when the hour does and it is the most expensive part of the snapshot.
/// </para>
/// </remarks>
/// <param name="rates">Record and error counts per service, from the Storage module.</param>
/// <param name="search">Hourly record counts, from the Storage module.</param>
/// <param name="alerts">Open and recently resolved alerts, from the Alerting module.</param>
/// <param name="storage">The size of log storage, from the Storage module.</param>
/// <param name="metrics">Request durations and disk usage, from the Storage module.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="incidents">
/// The incidents, so the Overview can show the alerts of one incident as one line (ADR 0058); null where the Alerting
/// module is not part of the host.
/// </param>
/// <param name="uptime">
/// The uptime checks, which name a check alert's thing by the check's ID; null where the Uptime module is not hosted.
/// </param>
internal sealed class HomeSnapshotBuilder(
    ILogRates rates,
    ILogSearch search,
    IAlertStates alerts,
    ILogStorageUsage storage,
    IMetricSearch metrics,
    TimeProvider clock,
    IIncidentReader? incidents = null,
    IUptimeHealth? uptime = null)
{
    /// <summary>The group every service is in until groupings exist.</summary>
    public const string ServicesGroup = "Services";

    /// <summary>The group every host is in until groupings exist.</summary>
    public const string HostsGroup = "Hosts";

    /// <summary>The group of database servers' alerts (ADR 0018).</summary>
    public const string DatabasesGroup = "Databases";

    /// <summary>The group of containers' alerts (ADR 0018).</summary>
    public const string ContainersGroup = "Containers";

    // The same window the built-in error-rate rule uses by default, so the numbers match the alerts.
    private static readonly TimeSpan _window = TimeSpan.FromMinutes(5);

    // A service that logged within the last hour is still shown, even when it is quiet right now.
    private static readonly TimeSpan _blockWindow = TimeSpan.FromHours(1);

    private static readonly TimeSpan _resolvedWindow = TimeSpan.FromDays(1);
    private static readonly TimeSpan _hourLength = TimeSpan.FromHours(1);

    // A full day, this hour included: the strip shows the last seven, the large-screen chart all of them (VEY-24).
    private const int _observedHours = 23;
    private const int _expectedHours = 6;
    private const int _historyDays = 7;

    // Kept per hour and per environments read, so a person never gets an expected load counted over another's scope.
    private readonly ConcurrentDictionary<(DateTimeOffset Hour, string Environments), ExpectedLoad> _expected = new();

    private readonly HomeMetricsOutlook _metrics = new(metrics);

    /// <summary>Builds the snapshot of one environment, or of all of them together.</summary>
    /// <param name="environment">The environment to show, or null for all.</param>
    /// <param name="access">
    /// The environments the person sees (ADR 0047): the snapshot holds nothing of any other, nor anything without one
    /// for a person who does not see every environment.
    /// </param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The snapshot.</returns>
    public async Task<HomeResponse> BuildAsync(
        string? environment,
        ReadScope access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(access);

        var now = clock.GetUtcNow();
        var hour = new DateTimeOffset(now.Ticks - (now.Ticks % TimeSpan.TicksPerHour), TimeSpan.Zero);
        var scope = new Scope(environment, access);
        var environments = access.Narrow(environment);

        // Only the blocks the person sees (ADR 0047): the services whose logs it counts, and the alerts' subjects.
        var current = Seen(await rates.GetServiceRatesAsync(now - _window, now, cancellationToken), access);
        var recent = Seen(await rates.GetServiceRatesAsync(now - _blockWindow, now, cancellationToken), access);
        // Advice is left out: the home tells what needs someone, and advice never counts against health (ADR 0061).
        var known = (await alerts.ListAsync(now - _resolvedWindow, cancellationToken))
            .Where(alert => alert.Severity >= AlertSeverity.Warning
                && access.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name))
            .ToList();
        var usage = await storage.GetUsageAsync(cancellationToken);
        var observed = await search.SummarizeAsync(
            Query(hour.AddHours(-_observedHours), now, environments, access.Blocks),
            _hourLength,
            cancellationToken);
        var expected = await ExpectedAsync(hour, environments, access.Blocks, cancellationToken);
        var latency = await _metrics.LatencyAsync(environment, access.Visible, access.Blocks, now, cancellationToken);
        var disks = await _metrics.DisksAsync(environment, access.Visible, access.Blocks, now, cancellationToken);

        var open = known.Where(alert => alert.ResolvedAt is null).ToList();

        // Which incident each open alert is in, and the checks only when a check has an alert, to name its thing.
        var members = incidents is null || open.Count == 0
            ? new Dictionary<Guid, Guid>()
            : await incidents.ListOpenMembersAsync(cancellationToken);
        var checks = uptime is not null && known.Any(alert => alert.Subject.Kind == AlertBlockKind.Check)
            ? await uptime.ListAsync(cancellationToken)
            : [];

        HomeAlertResponse ToResponse(AlertState alert, int? number) =>
            Response(alert, number, members.TryGetValue(alert.Id, out var incident) ? incident : null, checks);

        var numbered = open
            .Where(alert => scope.Includes(alert.Environment))
            .OrderByDescending(alert => alert.Severity)
            .ThenBy(alert => alert.OpenedAt)
            .ThenBy(alert => alert.Subject.Name, StringComparer.Ordinal)
            .ThenBy(alert => alert.Subject.Part, StringComparer.Ordinal)
            .Select((alert, index) => ToResponse(alert, index + 1))
            .ToList();
        var resolved = known
            .Where(alert => alert.ResolvedAt is not null && scope.Includes(alert.Environment))
            .OrderByDescending(alert => alert.ResolvedAt)
            .Select(alert => ToResponse(alert, null))
            .ToList();

        var scoped = current.Where(rate => scope.Includes(rate.Environment)).ToList();
        var records = scoped.Sum(rate => rate.Total);
        var ratio = Ratio(records, scoped.Sum(rate => rate.Errors));
        var kind = ConditionOf(numbered.Select(alert => alert.Severity));
        var blocks = Blocks(scope, current, recent, open);

        return new HomeResponse(
            environment,
            now,
            Environments(current, recent, open, access),
            new HomeConditionResponse(kind, kind == HomeConditionKind.Clear ? null : GroupOf(numbered[0]), ratio),
            new HealthCountsResponse(
                blocks.Count(block => block.Health == BlockHealth.Critical),
                blocks.Count(block => block.Health == BlockHealth.Warning),
                blocks.Count(block => block.Health == BlockHealth.Ok),
                blocks.Count(block => block.Health == BlockHealth.Unknown)),
            numbered,
            resolved,
            blocks,
            new HomeMetricsResponse(ratio, records / _window.TotalSeconds, records, (int)_window.TotalSeconds, latency),
            HomeEstate.Totals(new HourlyResponse(observed.Buckets, expected.Hours, expected.DaysOfHistory)),
            // The installation's log storage goes only to those who see everything (ADR 0047).
            access.IsLimited ? null : LogStorageOutlook.From(usage),
            disks)
        {
            Estate = HomeEstate.Build(blocks, disks, numbered),
        };
    }

    /// <summary>
    /// Forgets the expected load worked out from history, so the next snapshot reads the history again: after "Clear
    /// all telemetry" the history is gone (VEY-59).
    /// </summary>
    public void Forget() => _expected.Clear();

    private async Task<ExpectedLoad> ExpectedAsync(
        DateTimeOffset hour,
        IReadOnlyList<string>? environments,
        VisibleBlocks? blocks,
        CancellationToken cancellationToken)
    {
        // Kept by the blocks read too, so a person never gets a load counted over blocks they do not see (ADR 0047).
        var read = (environments is null ? "*" : string.Join('\n', environments))
            + (blocks is null ? "" : "\u001f" + blocks.Key);

        if (_expected.TryGetValue((hour, read), out var cached))
        {
            return cached;
        }

        var history = await search.SummarizeAsync(
            Query(hour.AddDays(-_historyDays), hour, environments, blocks),
            _hourLength,
            cancellationToken);
        var expected = ExpectedLoad.Calculate(history.Buckets, hour, _expectedHours);

        // Entries of earlier hours are never read again.
        foreach (var key in _expected.Keys.Where(key => key.Hour != hour))
        {
            _expected.TryRemove(key, out _);
        }

        _expected[(hour, read)] = expected;

        return expected;
    }

    private static List<BlockResponse> Blocks(
        Scope scope,
        IReadOnlyList<ServiceLogRate> current,
        IReadOnlyList<ServiceLogRate> recent,
        List<AlertState> open)
    {
        var now = current.ToDictionary(rate => (rate.Environment, rate.ServiceName));

        // Services are seen in their logs; hosts only through their alerts, until hosts have a block of their own.
        var keys = current.Select(rate => (rate.Environment, Kind: AlertBlockKind.Service, Name: rate.ServiceName))
            .Concat(recent.Select(rate => (rate.Environment, Kind: AlertBlockKind.Service, Name: rate.ServiceName)))
            .Concat(open.Select(alert => (alert.Environment, alert.Subject.Kind, alert.Subject.Name)))
            .Where(key => scope.Includes(key.Environment))
            .Distinct()
            .OrderBy(key => key.Kind)
            .ThenBy(key => key.Name, StringComparer.Ordinal)
            .ThenBy(key => key.Environment, StringComparer.Ordinal);

        return keys
            .Select(key =>
            {
                var subject = new AlertSubject(key.Kind, key.Name);
                var rate = key.Kind == AlertBlockKind.Service
                    ? now.GetValueOrDefault((key.Environment, key.Name))
                    : null;
                var lit = open
                    .Where(alert => alert.Environment == key.Environment
                        && alert.Subject.Kind == key.Kind
                        && alert.Subject.Name == key.Name)
                    .ToList();
                var health = lit.Count == 0
                    ? BlockHealth.Ok
                    : lit.Max(alert => alert.Severity) == AlertSeverity.Critical
                        ? BlockHealth.Critical
                        : BlockHealth.Warning;

                return new BlockResponse(
                    subject.BlockId(key.Environment),
                    subject.KindName,
                    key.Name,
                    key.Environment,
                    health,
                    lit.Select(alert => alert.Id).ToList(),
                    rate?.Total ?? 0,
                    rate?.Errors ?? 0,
                    Ratio(rate?.Total ?? 0, rate?.Errors ?? 0));
            })
            .ToList();
    }

    private static List<HomeEnvironmentResponse> Environments(
        IReadOnlyList<ServiceLogRate> current,
        IReadOnlyList<ServiceLogRate> recent,
        List<AlertState> open,
        ReadScope access)
    {
        var names = current.Select(rate => rate.Environment)
            .Concat(recent.Select(rate => rate.Environment))
            .Concat(open.Select(alert => alert.Environment))
            .OfType<string>()
            .Where(access.Sees)
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal);

        return names
            .Select(name =>
            {
                var rates = current.Where(rate => rate.Environment == name).ToList();
                var severities = open.Where(alert => alert.Environment == name).Select(alert => alert.Severity);

                return new HomeEnvironmentResponse(
                    name,
                    ConditionOf(severities),
                    Ratio(rates.Sum(rate => rate.Total), rates.Sum(rate => rate.Errors)));
            })
            .ToList();
    }

    private static HomeConditionKind ConditionOf(IEnumerable<AlertSeverity> severities)
    {
        var worst = severities.Select(severity => (AlertSeverity?)severity).Max();

        return worst switch
        {
            AlertSeverity.Critical => HomeConditionKind.Storm,
            AlertSeverity.Warning => HomeConditionKind.Showers,
            _ => HomeConditionKind.Clear,
        };
    }

    private static string GroupOf(HomeAlertResponse alert) => alert.Kind switch
    {
        "host" => HostsGroup,
        "database" => DatabasesGroup,
        "container" => ContainersGroup,
        _ => ServicesGroup,
    };

    /// <summary>An open or resolved alert as the home and the Overview's headline (ADR 0081) show it.</summary>
    /// <param name="alert">The alert.</param>
    /// <param name="number">Its place in the list, worst first; null for a resolved one.</param>
    /// <param name="incident">The open incident it is in; null for none.</param>
    /// <param name="checks">The checks, to name the thing of a check's alert.</param>
    /// <returns>The alert.</returns>
    internal static HomeAlertResponse Response(
        AlertState alert,
        int? number,
        Guid? incident,
        IReadOnlyList<CheckHealth> checks) => new(
        number,
        alert.Id,
        alert.Subject.BlockId(alert.Environment),
        alert.Subject.Kind == AlertBlockKind.Service ? alert.Subject.Name : null,
        alert.Subject.KindName,
        alert.Subject.Name,
        alert.Subject.Part,
        alert.Environment,
        alert.Rule,
        alert.Severity,
        alert.Value,
        alert.Peak,
        alert.Threshold,
        (int)alert.Window.TotalSeconds,
        alert.OpenedAt,
        alert.ResolvedAt,
        incident,
        ThingOfAlert.IdOf(alert, checks)?.ToString());

    private static double? Ratio(long total, long errors) => total == 0 ? null : (double)errors / total;

    // The limit is required by the query record but not used for counting.
    private static LogQuery Query(
        DateTimeOffset from,
        DateTimeOffset to,
        IReadOnlyList<string>? environments,
        VisibleBlocks? blocks) =>
        new(from, to, null, null, null, null, 1, null, environments, Blocks: blocks);

    // The log rates of the services the person sees (ADR 0047).
    private static List<ServiceLogRate> Seen(IReadOnlyList<ServiceLogRate> rates, ReadScope access) =>
        [.. rates.Where(rate => access.SeesBlock(AlertBlockKind.Service, rate.Environment, rate.ServiceName))];

    // A null environment means every one, including records without one, of those the person sees.
    private sealed record Scope(string? Environment, ReadScope Access)
    {
        public bool Includes(string? environment) =>
            (Environment is null || environment == Environment) && Access.Sees(environment);
    }
}
