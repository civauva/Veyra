using Veyra.Core.Flow;
using Veyra.Core.LogKeeping;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Pipeline;

namespace Veyra.Ingestion.Flow;

/// <summary>
/// Measures the ingestion in memory for the Data flow screen (VEY-125, ADR 0045): what each sender had accepted or
/// refused, and what each queue took in and its writer stored. The pipelines and writers call it on every request
/// and batch, so each call is a few additions under one short lock; reading it never blocks them for long.
/// </summary>
/// <remarks>
/// Senders are named by the resource that produced their records, so a service sending through a Collector counts
/// as that service. At most <see cref="MaxSenders"/> are tracked; beyond that, senders not seen for 10 minutes are
/// forgotten, and a new one is still counted in its queue's figures.
/// </remarks>
/// <param name="logs">The logs queue.</param>
/// <param name="spans">The spans queue.</param>
/// <param name="points">The metric points queue.</param>
/// <param name="clock">The clock.</param>
internal sealed class IngestionFlow(LogQueue logs, SpanQueue spans, MetricQueue points, TimeProvider clock)
    : IIngestionFlow
{
    /// <summary>The most senders tracked at once.</summary>
    public const int MaxSenders = 1_000;

    /// <summary>The attribute an OpenTelemetry SDK sets on its resource.</summary>
    public const string SdkAttribute = "telemetry.sdk.name";

    private static readonly TimeSpan _second = TimeSpan.FromSeconds(1);

    private static readonly TimeSpan _minute = TimeSpan.FromMinutes(1);

    private static readonly TimeSpan _forgetAfter = TimeSpan.FromMinutes(10);

    private readonly Lock _gate = new();

    private readonly DateTimeOffset _since = clock.GetUtcNow();

    private readonly Dictionary<(string Kind, string Name), Sender> _senders = [];

    private readonly Dictionary<IngestSignal, Signal> _signals = new()
    {
        [IngestSignal.Logs] = new Signal(),
        [IngestSignal.Spans] = new Signal(),
        [IngestSignal.Points] = new Signal(),
    };

    private readonly RollingCount _keysRefused = new(60, _minute);

    private readonly RollingCount _forbidden = new(60, _minute);

    // Lines dropped by a rule or a key's minimum level, by rule and key; the empty ID stands for none.
    private readonly Dictionary<(Guid Rule, Guid Key), RollingCount> _ruleDrops = [];

    /// <summary>Counts the records a queue accepted, by the sender that produced them.</summary>
    /// <typeparam name="T">The kind of record.</typeparam>
    /// <param name="signal">The queue's signal.</param>
    /// <param name="key">The request's key.</param>
    /// <param name="records">The accepted records.</param>
    /// <param name="origin">Each record's service, host, and resource attributes.</param>
    public void Accepted<T>(
        IngestSignal signal,
        IngestionKeyCheck key,
        IReadOnlyList<T> records,
        Func<T, (string Service, string? Host, IReadOnlyDictionary<string, string> Resource)> origin)
    {
        Count(signal, key, records, origin, refused: false);
    }

    /// <summary>Counts a request a full queue refused, with the records it held.</summary>
    /// <typeparam name="T">The kind of record.</typeparam>
    /// <param name="signal">The queue's signal.</param>
    /// <param name="key">The request's key.</param>
    /// <param name="records">The refused records.</param>
    /// <param name="origin">Each record's service, host, and resource attributes.</param>
    public void Refused<T>(
        IngestSignal signal,
        IngestionKeyCheck key,
        IReadOnlyList<T> records,
        Func<T, (string Service, string? Host, IReadOnlyDictionary<string, string> Resource)> origin)
    {
        Count(signal, key, records, origin, refused: true);
    }

    /// <summary>Counts a batch a writer stored.</summary>
    /// <param name="signal">The writer's signal.</param>
    /// <param name="records">How many records it held.</param>
    /// <param name="took">How long storing it took.</param>
    public void Stored(IngestSignal signal, int records, TimeSpan took)
    {
        var now = clock.GetUtcNow();

        lock (_gate)
        {
            var counts = _signals[signal];
            counts.Out.Add(now, records);
            counts.Batches.Add(now, 1);
            counts.WriteTicks.Add(now, took.Ticks);
        }
    }

    /// <summary>
    /// Counts log lines a drop rule or a key's minimum level dropped before the queue (ADR 0060 section 7), by rule and
    /// key, so nothing is lost without a trace.
    /// </summary>
    /// <param name="key">The request's key.</param>
    /// <param name="rule">The drop rule; null for the key's minimum level.</param>
    /// <param name="records">How many lines it dropped.</param>
    public void DroppedByRule(IngestionKeyCheck key, Guid? rule, int records)
    {
        ArgumentNullException.ThrowIfNull(key);

        if (records == 0)
        {
            return;
        }

        var now = clock.GetUtcNow();

        lock (_gate)
        {
            _signals[IngestSignal.Logs].RuleDropped.Add(now, records);

            var tally = (rule ?? Guid.Empty, key.KeyId ?? Guid.Empty);

            if (!_ruleDrops.TryGetValue(tally, out var count))
            {
                count = new RollingCount(60, _minute);
                _ruleDrops[tally] = count;
            }

            count.Add(now, records);
        }
    }

    /// <summary>
    /// Counts records a key may not send (VEY-247): audit or agent records from a browser key, or a probe's answer from
    /// a key that is no agent's. Many of them mean someone is trying to forge what Veyra keeps.
    /// </summary>
    /// <param name="records">How many records were refused.</param>
    public void Forbidden(int records)
    {
        if (records == 0)
        {
            return;
        }

        var now = clock.GetUtcNow();

        lock (_gate)
        {
            _forbidden.Add(now, records);
        }
    }

    /// <summary>Counts a request refused for a missing or wrong ingestion key.</summary>
    public void KeyRefused()
    {
        var now = clock.GetUtcNow();

        lock (_gate)
        {
            _keysRefused.Add(now, 1);
        }
    }

    /// <inheritdoc/>
    public IngestionFlowSnapshot Snapshot()
    {
        var now = clock.GetUtcNow();

        lock (_gate)
        {
            Forget(now);

            var senders = _senders.Values
                .Select(sender => new SenderFlow(
                    sender.Kind,
                    sender.Name,
                    sender.Key,
                    [.. sender.Signals.Order()],
                    sender.Records.Sum(now, 10) / 10d,
                    sender.Recent.Sum(now, 10),
                    sender.Refused.Sum(now, 60),
                    sender.LastSeen))
                .OrderByDescending(sender => sender.RecordsLastTenMinutes)
                .ThenBy(sender => sender.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();

            var queues = new List<QueueFlow>
            {
                Queue(IngestSignal.Logs, logs.Queued, logs.Capacity, now),
                Queue(IngestSignal.Spans, spans.Queued, spans.Capacity, now),
                Queue(IngestSignal.Points, points.Queued, points.Capacity, now),
            };

            var ruleDrops = _ruleDrops
                .Select(pair => new LogRuleDrops(
                    pair.Key.Rule == Guid.Empty ? null : pair.Key.Rule,
                    pair.Key.Key == Guid.Empty ? null : pair.Key.Key,
                    pair.Value.Sum(now, 60)))
                .Where(drops => drops.LastHour > 0)
                .OrderByDescending(drops => drops.LastHour)
                .ToList();

            return new IngestionFlowSnapshot(
                now,
                _since,
                senders,
                queues,
                _keysRefused.Sum(now, 60),
                Writers: 3,
                MaxBatch: 10_000)
            {
                RuleDrops = ruleDrops,
                ForbiddenLastHour = _forbidden.Sum(now, 60),
            };
        }
    }

    private void Count<T>(
        IngestSignal signal,
        IngestionKeyCheck key,
        IReadOnlyList<T> records,
        Func<T, (string Service, string? Host, IReadOnlyDictionary<string, string> Resource)> origin,
        bool refused)
    {
        if (records.Count == 0)
        {
            return;
        }

        var now = clock.GetUtcNow();

        lock (_gate)
        {
            var counts = _signals[signal];

            if (refused)
            {
                counts.Refused.Add(now, 1);
                counts.Dropped.Add(now, records.Count);
            }
            else
            {
                counts.In.Add(now, records.Count);
            }

            // A request mostly holds the records of one resource, so runs of the same one are counted together.
            Sender? current = null;
            (string Service, string? Host) last = default;
            var run = 0;

            foreach (var record in records)
            {
                var (service, host, resource) = origin(record);

                if (current is not null && service == last.Service && host == last.Host)
                {
                    run++;

                    continue;
                }

                Add(current, run, refused, signal, key, now);
                current = Find(key, service, host, resource, now);
                last = (service, host);
                run = 1;
            }

            Add(current, run, refused, signal, key, now);
        }
    }

    private Sender? Find(
        IngestionKeyCheck key,
        string service,
        string? host,
        IReadOnlyDictionary<string, string> resource,
        DateTimeOffset now)
    {
        var kind = key.FromBrowser ? "browser" : resource.ContainsKey(SdkAttribute) ? "sdk" : "collector";
        var name = kind == "collector" ? host ?? service : service;

        if (_senders.TryGetValue((kind, name), out var sender))
        {
            return sender;
        }

        if (_senders.Count >= MaxSenders)
        {
            Forget(now);

            if (_senders.Count >= MaxSenders)
            {
                return null;
            }
        }

        sender = new Sender(kind, name);
        _senders[(kind, name)] = sender;

        return sender;
    }

    private static void Add(
        Sender? sender,
        int records,
        bool refused,
        IngestSignal signal,
        IngestionKeyCheck key,
        DateTimeOffset now)
    {
        if (sender is null || records == 0)
        {
            return;
        }

        sender.LastSeen = now;
        sender.Key = key.KeyId;
        sender.Signals.Add(signal);

        if (refused)
        {
            sender.Refused.Add(now, 1);
        }
        else
        {
            sender.Records.Add(now, records);
            sender.Recent.Add(now, records);
        }
    }

    private void Forget(DateTimeOffset now)
    {
        foreach (var (id, sender) in _senders)
        {
            if (now - sender.LastSeen > _forgetAfter)
            {
                _senders.Remove(id);
            }
        }
    }

    private QueueFlow Queue(IngestSignal signal, int queued, int capacity, DateTimeOffset now)
    {
        var counts = _signals[signal];
        var batches = counts.Batches.Sum(now, 60);

        return new QueueFlow(
            signal,
            queued,
            capacity,
            counts.In.Sum(now, 10) / 10d,
            counts.Out.Sum(now, 10) / 10d,
            counts.Refused.Sum(now, 60),
            counts.Dropped.Sum(now, 60),
            counts.Dropped.Sum(now, 3_600),
            batches,
            counts.Out.Sum(now, 60),
            batches == 0 ? null : TimeSpan.FromTicks(counts.WriteTicks.Sum(now, 60) / batches).TotalSeconds)
        {
            RuleDroppedLastHour = counts.RuleDropped.Sum(now, 3_600),
        };
    }

    // What one signal's queue took in, refused, and stored, by the second for the last hour.
    private sealed class Signal
    {
        public RollingCount In { get; } = new(3_600, _second);

        public RollingCount Out { get; } = new(3_600, _second);

        public RollingCount Refused { get; } = new(3_600, _second);

        public RollingCount Dropped { get; } = new(3_600, _second);

        public RollingCount RuleDropped { get; } = new(3_600, _second);

        public RollingCount Batches { get; } = new(60, _second);

        public RollingCount WriteTicks { get; } = new(60, _second);
    }

    // One sender: records by the second for 10 seconds, by the minute for 10 minutes, and refusals for a minute.
    private sealed class Sender(string kind, string name)
    {
        public string Kind { get; } = kind;

        public string Name { get; } = name;

        public Guid? Key { get; set; }

        public HashSet<IngestSignal> Signals { get; } = [];

        public DateTimeOffset LastSeen { get; set; }

        public RollingCount Records { get; } = new(10, _second);

        public RollingCount Recent { get; } = new(10, _minute);

        public RollingCount Refused { get; } = new(60, _second);
    }
}
