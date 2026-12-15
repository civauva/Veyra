using System.Collections.Concurrent;
using System.Globalization;
using OpenTelemetry.Proto.Collector.Trace.V1;
using OpenTelemetry.Proto.Common.V1;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// Counts in memory what browser apps' click traces say (ADR 0086): the traces each catch rule caught, written to the
/// database every 10 seconds, and each action's clicks over the last hour, estimated from the clicks kept by the rate,
/// so the rate can aim at about 30 traces of each action an hour. A restart starts the estimates again.
/// </summary>
/// <param name="clock">The clock for the minutes the clicks are counted in.</param>
internal sealed class ClickCounter(TimeProvider clock)
{
    /// <summary>The most actions counted per app; a page that names its actions after their IDs counts no more.</summary>
    public const int MostActions = 500;

    /// <summary>
    /// The most rules counted between two writes. Ten rules an app are active at most; a sender making IDs up counts no
    /// more than this, and its counts match no rule when written.
    /// </summary>
    public const int MostCaught = 1_000;

    private const int _minutes = 60;

    // Clicks counted for less than this long are scaled to an hour from this long, so one early click is no flood.
    private const int _leastMinutes = 10;

    private readonly ConcurrentDictionary<Guid, int> _caught = new();

    private readonly ConcurrentDictionary<Guid, AppClicks> _apps = new();

    private readonly long _started = Minute(clock.GetUtcNow());

    /// <summary>Counts the click traces of one request.</summary>
    /// <param name="app">The browser app that sent it.</param>
    /// <param name="request">The request, after its spans were accepted.</param>
    public void Observe(Guid app, ExportTraceServiceRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        var minute = Minute(clock.GetUtcNow());

        var spans = request.ResourceSpans.SelectMany(resource => resource.ScopeSpans).SelectMany(scope => scope.Spans);

        foreach (var span in spans)
        {
            // Only a trace's first span says why the trace was kept.
            if (!span.ParentSpanId.IsEmpty)
            {
                continue;
            }

            string? caught = null, action = null, reason = null;
            double? rate = null;

            foreach (var attribute in span.Attributes)
            {
                switch (attribute.Key)
                {
                    case "veyra.catch":
                        caught = Text(attribute.Value);
                        break;
                    case "veyra.action":
                        action = Text(attribute.Value);
                        break;
                    case "veyra.sample.reason":
                        reason = Text(attribute.Value);
                        break;
                    case "veyra.sample.rate":
                        rate = Number(attribute.Value);
                        break;
                }
            }

            if (Guid.TryParse(caught, out var rule) && (_caught.ContainsKey(rule) || _caught.Count < MostCaught))
            {
                _caught.AddOrUpdate(rule, 1, (_, count) => count + 1);
            }

            if (reason == "rate" && action is { Length: > 0 } && rate is > 0 and <= 1)
            {
                _apps.GetOrAdd(app, _ => new AppClicks()).Add(action, minute, 1 / rate.Value);
            }
        }
    }

    /// <summary>Takes the traces caught per rule since the last take.</summary>
    /// <returns>The counts, which are then zero.</returns>
    public IReadOnlyDictionary<Guid, int> TakeCaught()
    {
        var taken = new Dictionary<Guid, int>();

        foreach (var rule in _caught.Keys)
        {
            if (_caught.TryRemove(rule, out var count) && count > 0)
            {
                taken[rule] = count;
            }
        }

        return taken;
    }

    /// <summary>Gives back counts that could not be written, so the next write adds them.</summary>
    /// <param name="caught">The counts taken.</param>
    public void GiveBack(IReadOnlyDictionary<Guid, int> caught)
    {
        ArgumentNullException.ThrowIfNull(caught);

        foreach (var (rule, count) in caught)
        {
            if (_caught.ContainsKey(rule) || _caught.Count < MostCaught)
            {
                _caught.AddOrUpdate(rule, count, (_, now) => now + count);
            }
        }
    }

    /// <summary>Estimates each action's clicks an hour, from the clicks kept by the rate in the last hour.</summary>
    /// <param name="app">The browser app.</param>
    /// <returns>Clicks an hour per action that had any.</returns>
    public IReadOnlyDictionary<string, double> ClicksPerHour(Guid app)
    {
        if (!_apps.TryGetValue(app, out var clicks))
        {
            return new Dictionary<string, double>();
        }

        var now = Minute(clock.GetUtcNow());
        var counted = Math.Clamp(now - _started, _leastMinutes, _minutes);

        return clicks.Sum(now)
            .Where(pair => pair.Value > 0)
            .ToDictionary(pair => pair.Key, pair => pair.Value * _minutes / counted, StringComparer.Ordinal);
    }

    private static long Minute(DateTimeOffset time) => time.ToUnixTimeSeconds() / 60;

    private static string? Text(AnyValue value) =>
        value.ValueCase == AnyValue.ValueOneofCase.StringValue ? value.StringValue : null;

    private static double? Number(AnyValue value) => value.ValueCase switch
    {
        AnyValue.ValueOneofCase.DoubleValue => value.DoubleValue,
        AnyValue.ValueOneofCase.IntValue => value.IntValue,
        AnyValue.ValueOneofCase.StringValue when double.TryParse(
            value.StringValue,
            NumberStyles.Float,
            CultureInfo.InvariantCulture,
            out var parsed) => parsed,
        _ => null,
    };

    /// <summary>One app's clicks per action, in a ring of the last 60 minutes.</summary>
    private sealed class AppClicks
    {
        private readonly Dictionary<string, (long[] Minutes, double[] Clicks)> _actions = new(StringComparer.Ordinal);

        private readonly Lock _lock = new();

        public void Add(string action, long minute, double clicks)
        {
            lock (_lock)
            {
                if (!_actions.TryGetValue(action, out var ring))
                {
                    if (_actions.Count >= MostActions)
                    {
                        return;
                    }

                    ring = (new long[_minutes], new double[_minutes]);
                    _actions[action] = ring;
                }

                var slot = (int)(minute % _minutes);

                if (ring.Minutes[slot] != minute)
                {
                    ring.Minutes[slot] = minute;
                    ring.Clicks[slot] = 0;
                }

                ring.Clicks[slot] += clicks;
            }
        }

        public Dictionary<string, double> Sum(long now)
        {
            lock (_lock)
            {
                return _actions.ToDictionary(
                    pair => pair.Key,
                    pair => Enumerable.Range(0, _minutes)
                        .Where(slot => now - pair.Value.Minutes[slot] < _minutes)
                        .Sum(slot => pair.Value.Clicks[slot]),
                    StringComparer.Ordinal);
            }
        }
    }
}
