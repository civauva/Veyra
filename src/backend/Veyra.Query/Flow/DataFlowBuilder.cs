using System.Globalization;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Flow;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;

namespace Veyra.Query.Flow;

/// <summary>
/// Builds the Data flow screen's answer from the ingestion's own figures, the stores' sizes, the open alerts, and the
/// background work's runs (VEY-125, ADR 0045). Pure logic, tested without a database.
/// </summary>
internal static class DataFlowBuilder
{
    /// <summary>The queue's share at which it is a caution.</summary>
    public const double CautionRatio = 0.8;

    /// <summary>The queue's share at which it is a warning.</summary>
    public const double WarningRatio = 0.95;

    // The kinds of sender, in the screen's order, with where to see them.
    private static readonly (string Kind, string Label, string Href)[] _kinds =
    [
        ("sdk", "OTel SDKs", "/resources/services"),
        ("collector", "Collectors", "/resources/hosts"),
        ("agent", "Veyra agents", "/settings?section=Agents"),
        ("browser", "Browser apps", "/settings?section=Browser"),
    ];

    // The work Veyra always runs, in the screen's order, so each shows before its first run.
    private static readonly (string Id, string Name, TimeSpan Every)[] _work =
    [
        ("alert-evaluation", "Alert evaluation", TimeSpan.FromSeconds(30)),
        ("notification-delivery", "Outbox delivery", TimeSpan.FromSeconds(5)),
        ("storage-maintenance", "Partitions and retention", TimeSpan.FromHours(1)),
        ("issue-tracking", "Issue tracking", TimeSpan.FromSeconds(15)),
        ("digest", "Weekly digest", TimeSpan.FromMinutes(1)),
        ("access-cleanup", "Sign-in cleanup", TimeSpan.FromHours(1)),
    ];

    /// <summary>Builds the answer.</summary>
    /// <param name="flow">The ingestion's figures.</param>
    /// <param name="agentKeys">Each Veyra agent's name by its ingestion key.</param>
    /// <param name="agents">The agents and how they stand.</param>
    /// <param name="logs">The logs' size and retention.</param>
    /// <param name="metrics">The metrics' size, series, and retention.</param>
    /// <param name="sizes">The database's and the traces' sizes.</param>
    /// <param name="alerts">The alerts, open and recently resolved.</param>
    /// <param name="liveStreams">Live streams open now.</param>
    /// <param name="runs">The background work's latest runs.</param>
    /// <param name="endpoints">The OTLP ports in words, or null.</param>
    /// <returns>The answer.</returns>
    public static DataFlowResponse Build(
        IngestionFlowSnapshot flow,
        IReadOnlyDictionary<Guid, string> agentKeys,
        IReadOnlyList<AgentStatus> agents,
        LogStorageUsage logs,
        MetricStorageUsage metrics,
        StorageSizes sizes,
        IReadOnlyList<AlertState> alerts,
        int liveStreams,
        IReadOnlyList<BackgroundRun> runs,
        string? endpoints)
    {
        ArgumentNullException.ThrowIfNull(flow);

        var queues = flow.Queues
            .OrderBy(queue => Order(queue.Signal))
            .ToList();
        var senders = Senders(flow.Senders, agentKeys, agents);
        var batches = queues.Sum(queue => queue.BatchesLastMinute);
        var refused = queues.Where(queue => queue.RefusedLastMinute > 0).ToList();
        var lost = queues.Where(queue => queue.DroppedLastHour > 0).MaxBy(queue => queue.DroppedLastHour);
        var open = alerts.Where(alert => alert.ResolvedAt is null).ToList();
        var byId = runs.ToDictionary(run => run.Id, StringComparer.Ordinal);
        var delivery = byId.GetValueOrDefault("notification-delivery")?.Counts;

        return new DataFlowResponse(
            flow.At,
            flow.Since,
            new DataFlowFiguresResponse(
                queues.Sum(queue => queue.InPerSecond),
                senders.Sum(sender => sender.Count),
                queues.Sum(queue => queue.OutPerSecond),
                batches == 0 ? null : (double)queues.Sum(queue => queue.StoredLastMinute) / batches,
                refused.Sum(queue => queue.RefusedLastMinute),
                refused.Count == 0
                    ? null
                    : string.Join(" and ", refused.Select(queue => $"{Label(queue.Signal).ToLowerInvariant()} queue"))
                        + (refused.Count == 1 ? " is full" : " are full"),
                queues.Sum(queue => queue.DroppedLastHour),
                lost is null ? null : Name(lost.Signal),
                Lag(queues)),
            senders,
            new DataFlowReceiverResponse(endpoints, flow.KeysRefusedLastHour, flow.ForbiddenLastHour),
            [.. queues.Select(Queue)],
            new DataFlowWritersResponse(flow.Writers, flow.MaxBatch),
            new DataFlowStorageResponse(
                sizes.Database,
                sizes.DatabaseBytes,
                [
                    new DataFlowStoreResponse("logs", "Logs", logs.UsedBytes, logs.RetentionDays, "daily partitions"),
                    new DataFlowStoreResponse(
                        "metrics",
                        "Metrics",
                        metrics.UsedBytes,
                        metrics.RetentionDays,
                        $"{Compact(metrics.Series)} series"),
                    new DataFlowStoreResponse(
                        "traces",
                        "Traces",
                        sizes.TraceBytes,
                        sizes.TraceRetentionDays,
                        "spans and job runs"),
                ]),
            new DataFlowConsumersResponse(
                liveStreams,
                open.Count,
                open.Count(alert => alert.Severity == AlertSeverity.Critical),
                (byId.GetValueOrDefault("alert-evaluation")?.Every ?? _work[0].Every).TotalSeconds,
                delivery?.GetValueOrDefault("pending") ?? 0,
                delivery?.GetValueOrDefault("retrying") ?? 0),
            Work(byId, runs, agents, flow.At));
    }

    /// <summary>The kinds of sender, a Collector that sends with a Veyra agent's key counted as that agent.</summary>
    private static List<DataFlowSenderResponse> Senders(
        IReadOnlyList<SenderFlow> seen,
        IReadOnlyDictionary<Guid, string> agentKeys,
        IReadOnlyList<AgentStatus> agents)
    {
        var named = seen
            .Select(sender => sender.Kind == "collector" && sender.Key is { } key
                && agentKeys.TryGetValue(key, out var agent)
                    ? sender with { Kind = "agent", Name = agent }
                    : sender)
            .GroupBy(sender => (sender.Kind, sender.Name))
            .Select(group => group.First() with
            {
                PerSecond = group.Sum(one => one.PerSecond),
                RecordsLastTenMinutes = group.Sum(one => one.RecordsLastTenMinutes),
                RefusedLastMinute = group.Sum(one => one.RefusedLastMinute),
                Signals = [.. group.SelectMany(one => one.Signals).Distinct()],
            })
            .ToList();

        return
        [
            .. _kinds.Select(kind =>
            {
                var ofKind = named
                    .Where(sender => sender.Kind == kind.Kind)
                    .OrderByDescending(sender => sender.RecordsLastTenMinutes)
                    .ThenBy(sender => sender.Name, StringComparer.OrdinalIgnoreCase)
                    .ToList();
                var refused = ofKind.Sum(sender => sender.RefusedLastMinute);
                var agentTrouble = kind.Kind == "agent"
                    && agents.Any(agent => agent.State is not ("Online" or "NotConnected"));

                return new DataFlowSenderResponse(
                    kind.Kind,
                    kind.Label,
                    ofKind.Count,
                    [.. ofKind.Take(5).Select(sender => sender.Name)],
                    [.. ofKind.SelectMany(sender => sender.Signals).Distinct().Order().Select(Name)],
                    ofKind.Sum(sender => sender.PerSecond),
                    refused,
                    refused > 0 || agentTrouble ? "caution" : ofKind.Count == 0 ? "unknown" : "ok",
                    kind.Href);
            }),
        ];
    }

    private static DataFlowQueueResponse Queue(QueueFlow queue)
    {
        var ratio = queue.Capacity <= 0 ? 0 : Math.Min(1, (double)queue.Queued / queue.Capacity);
        var state = ratio >= WarningRatio || queue.DroppedLastMinute > 0 ? "warning"
            : ratio >= CautionRatio || queue.DroppedLastHour > 0 ? "caution"
            : "ok";

        return new DataFlowQueueResponse(
            Name(queue.Signal),
            $"{Label(queue.Signal)} queue",
            queue.Queued,
            queue.Capacity,
            ratio,
            queue.InPerSecond,
            queue.OutPerSecond,
            queue.DroppedLastHour,
            state,
            queue.RuleDroppedLastHour);
    }

    // A record waits behind what is queued, at the writer's pace, and then for its own batch to be written: the
    // slowest queue says how long received takes to become searchable.
    private static double? Lag(IReadOnlyList<QueueFlow> queues)
    {
        var written = queues.Where(queue => queue.WriteSeconds is not null).ToList();

        return written.Count == 0
            ? null
            : written.Max(queue =>
                (queue.OutPerSecond > 0 ? queue.Queued / queue.OutPerSecond : 0) + queue.WriteSeconds!.Value);
    }

    private static List<DataFlowWorkResponse> Work(
        Dictionary<string, BackgroundRun> byId,
        IReadOnlyList<BackgroundRun> runs,
        IReadOnlyList<AgentStatus> agents,
        DateTimeOffset now)
    {
        var work = _work
            .Select(known => byId.TryGetValue(known.Id, out var run)
                ? Work(run, now)
                : new DataFlowWorkResponse(known.Id, known.Name, Schedule(known.Every), null, null, "unknown"))
            .Concat(runs
                .Where(run => !_work.Any(known => known.Id == run.Id))
                .Select(run => Work(run, now)))
            .ToList();

        var online = agents.Count(agent => agent.State == "Online");
        var installed = agents.Count(agent => agent.State != "NotConnected");

        work.Add(new DataFlowWorkResponse(
            "agent-supervision",
            "Agent supervision",
            "OpAMP",
            agents.Max(agent => agent.LastSeenAt),
            installed == 0 ? "no agent installed" : $"{online} of {installed} connected",
            installed == 0 ? "unknown" : online < installed ? "caution" : "ok"));

        return work;
    }

    private static DataFlowWorkResponse Work(BackgroundRun run, DateTimeOffset now)
    {
        var overdue = now - run.At > run.Every * 2;

        return new DataFlowWorkResponse(
            run.Id,
            run.Name,
            Schedule(run.Every),
            run.At,
            overdue && run.Detail is null ? "overdue" : run.Detail,
            !run.Succeeded || overdue ? "caution" : "ok");
    }

    private static string Schedule(TimeSpan every)
    {
        if (every == TimeSpan.FromDays(1))
        {
            return "daily";
        }

        if (every == TimeSpan.FromHours(1))
        {
            return "hourly";
        }

        if (every == TimeSpan.FromMinutes(1))
        {
            return "every minute";
        }

        return every >= TimeSpan.FromMinutes(1)
            ? string.Create(CultureInfo.InvariantCulture, $"every {every.TotalMinutes:0.#} min")
            : string.Create(CultureInfo.InvariantCulture, $"every {every.TotalSeconds:0.#} s");
    }

    private static string Compact(long count) =>
        count < 1_000
            ? count.ToString(CultureInfo.InvariantCulture)
            : count < 1_000_000
                ? string.Create(CultureInfo.InvariantCulture, $"{count / 1_000d:0.#}k")
                : string.Create(CultureInfo.InvariantCulture, $"{count / 1_000_000d:0.#}M");

    private static int Order(IngestSignal signal) => signal switch
    {
        IngestSignal.Logs => 0,
        IngestSignal.Points => 1,
        _ => 2,
    };

    private static string Name(IngestSignal signal) => signal switch
    {
        IngestSignal.Logs => "logs",
        IngestSignal.Points => "metrics",
        _ => "traces",
    };

    private static string Label(IngestSignal signal) => signal switch
    {
        IngestSignal.Logs => "Logs",
        IngestSignal.Points => "Metrics",
        _ => "Traces",
    };
}
