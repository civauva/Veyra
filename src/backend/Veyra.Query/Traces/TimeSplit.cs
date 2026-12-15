using Veyra.Core.Traces;
using Veyra.Query.Traces.Api;

namespace Veyra.Query.Traces;

/// <summary>
/// Where a trace's time went, by layer (ADR 0086): the browser, the network and the path between, the backend, the
/// database, and other calls. Worked out from durations only, so the browser's and the server's clocks are never
/// compared. Pure.
/// </summary>
internal static class TimeSplit
{
    /// <summary>The attribute a click's span names its action with.</summary>
    public const string ActionKey = "veyra.action";

    /// <summary>How many other calls the split names.</summary>
    private const int _targetCount = 3;

    /// <summary>Splits a trace's time by layer.</summary>
    /// <param name="spans">Every span of the trace that has arrived.</param>
    /// <returns>The split, or <see langword="null"/> when there are no spans.</returns>
    public static TimeSplitResponse? Of(IReadOnlyList<Span> spans)
    {
        ArgumentNullException.ThrowIfNull(spans);

        if (spans.Count == 0)
        {
            return null;
        }

        var ids = spans.Select(span => span.SpanId).ToHashSet(StringComparer.Ordinal);
        var children = spans
            .Where(span => span.ParentSpanId is not null && ids.Contains(span.ParentSpanId))
            .ToLookup(span => span.ParentSpanId!, StringComparer.Ordinal);
        var tops = spans.Where(span => span.ParentSpanId is null || !ids.Contains(span.ParentSpanId)).ToList();

        // The real root when it arrived; otherwise the longest span whose parent is missing, such as a browser call
        // whose click was not sent.
        var root = tops.Where(span => span.ParentSpanId is null).MaxBy(span => span.Duration)
            ?? tops.MaxBy(span => span.Duration)
            ?? spans[0];
        var tree = TreeBelow(root, children);
        var splits = new Dictionary<string, Layers>(StringComparer.Ordinal);

        // Children before their parents, so each span's split is built from its children's.
        for (var index = tree.Count - 1; index >= 0; index--)
        {
            var span = tree[index];
            splits[span.SpanId] = SplitOf(span, children[span.SpanId].ToList(), splits);
        }

        var total = splits[root.SpanId];
        var (before, after) = BrowserEnds(root, children[root.SpanId].ToList());

        return new TimeSplitResponse(
            Milliseconds(root.Duration),
            total.Browser,
            before,
            after,
            total.Network,
            NetworkOf(tree),
            total.Backend,
            total.Database,
            total.Other,
            IsFetch(root) ? "fetch" : IsBrowser(root) ? "click" : "server",
            root.Attributes.GetValueOrDefault(ActionKey) ?? (IsBrowser(root) && !IsFetch(root) ? root.Name : null),
            tree.Count(span => !IsBrowser(span) && TraceView.IsDatabase(span)),
            TargetsOf(tree, children));
    }

    /// <summary>Whether a browser sent the span.</summary>
    /// <param name="span">The span.</param>
    /// <returns>Whether its SDK is the browser's.</returns>
    public static bool IsBrowser(Span span) =>
        span.ResourceAttributes.GetValueOrDefault("telemetry.sdk.language") == "webjs";

    /// <summary>Whether the span is a browser's call out of the page.</summary>
    /// <param name="span">The span.</param>
    /// <returns>Whether a browser sent it as an HTTP client span.</returns>
    public static bool IsFetch(Span span) =>
        IsBrowser(span)
        && span.Kind == SpanKind.Client
        && (span.Attributes.ContainsKey("http.request.method") || span.Attributes.ContainsKey("http.method"));

    /// <summary>
    /// The layer a span is drawn in on the waterfall (ADR 0086): a browser's call out of the page is the network's,
    /// though its time is split between the network and the server that answered it.
    /// </summary>
    /// <param name="span">The span.</param>
    /// <returns><c>browser</c>, <c>network</c>, <c>backend</c>, <c>database</c>, or <c>other</c>.</returns>
    public static string LayerName(Span span) =>
        IsFetch(span) ? "network" : LayerOf(span).ToString().ToLowerInvariant();

    private static List<Span> TreeBelow(Span root, ILookup<string, Span> children)
    {
        var tree = new List<Span>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var waiting = new Stack<Span>([root]);

        // A stack instead of recursion, so a very deep trace cannot run out of stack; a span seen twice is a loop.
        while (waiting.TryPop(out var span))
        {
            if (!seen.Add(span.SpanId))
            {
                continue;
            }

            tree.Add(span);

            foreach (var child in children[span.SpanId])
            {
                waiting.Push(child);
            }
        }

        return tree;
    }

    private static Layers SplitOf(Span span, List<Span> children, Dictionary<string, Layers> splits)
    {
        var duration = Milliseconds(span.Duration);

        if (IsFetch(span))
        {
            return FetchSplit(duration, children.Where(child => !IsBrowser(child)).ToList(), splits);
        }

        var browser = IsBrowser(span);
        var inClock = children.Where(child => IsBrowser(child) == browser).ToList();
        var outOfClock = children.Where(child => IsBrowser(child) != browser).ToList();
        var from = span.Start;
        var to = span.Start + span.Duration;
        var covered = Union(inClock.Select(child => Clip(child, from, to)));
        var sum = Layers.None;
        var lengths = 0.0;

        foreach (var child in inClock)
        {
            var (start, end) = Clip(child, from, to);
            var length = Milliseconds(end - start);
            var whole = Milliseconds(child.Duration);

            lengths += length;
            sum += whole > 0 ? splits[child.SpanId] * (length / whole) : Layers.None;
        }

        // Children side by side are scaled to the time they cover together, so parallel work is not counted twice.
        var inside = lengths > covered && lengths > 0 ? sum * (covered / lengths) : sum;

        // A child in the other clock cannot be placed in time; it takes what of the span's own time it can.
        var left = Math.Max(0, duration - covered);
        var foreign = outOfClock.Aggregate(Layers.None, (total, child) => total + splits[child.SpanId]);
        var foreignTime = foreign.Total;
        var fitted = foreignTime > left && foreignTime > 0 ? foreign * (left / foreignTime) : foreign;

        return inside + fitted + Layers.Of(LayerOf(span), Math.Max(0, left - fitted.Total));
    }

    private static Layers FetchSplit(double duration, List<Span> servers, Dictionary<string, Layers> splits)
    {
        if (servers.Count == 0)
        {
            // Nothing traced the far end: a call the page made that Veyra cannot see into.
            return Layers.Of(Layer.Other, duration);
        }

        var covered = Union(servers.Select(server => (server.Start, server.Start + server.Duration)));
        var sum = servers.Aggregate(Layers.None, (total, server) => total + splits[server.SpanId]);
        var inside = sum.Total > covered && sum.Total > 0 ? sum * (covered / sum.Total) : sum;

        // The server's own clock may run a little faster than the browser's; it never takes more than the call.
        if (covered >= duration)
        {
            return covered > 0 ? inside * (duration / covered) : inside;
        }

        return inside + Layers.Of(Layer.Network, duration - covered);
    }

    private static (double Before, double After) BrowserEnds(Span root, List<Span> children)
    {
        if (!IsBrowser(root) || IsFetch(root))
        {
            return (0, 0);
        }

        var calls = children.Where(IsBrowser).ToList();

        if (calls.Count == 0)
        {
            return (0, 0);
        }

        var duration = Milliseconds(root.Duration);
        var before = Milliseconds(calls.Min(child => child.Start) - root.Start);
        var after = Milliseconds(root.Start + root.Duration - calls.Max(child => child.Start + child.Duration));

        return (Math.Clamp(before, 0, duration), Math.Clamp(after, 0, duration));
    }

    private static NetworkPartsResponse? NetworkOf(List<Span> tree)
    {
        double dns = 0, connect = 0, tls = 0;
        var measured = false;

        foreach (var fetch in tree.Where(IsFetch))
        {
            var moments = fetch.Events
                .GroupBy(happened => happened.Name, StringComparer.Ordinal)
                .ToDictionary(group => group.Key, group => group.First().Timestamp, StringComparer.Ordinal);

            measured |= moments.ContainsKey("domainLookupStart") || moments.ContainsKey("connectStart");
            dns += Between(moments, "domainLookupStart", "domainLookupEnd");
            connect += Between(moments, "connectStart", "connectEnd");
            tls += Between(moments, "secureConnectionStart", "connectEnd");
        }

        return measured ? new NetworkPartsResponse(dns, connect, tls) : null;
    }

    private static double Between(Dictionary<string, DateTimeOffset> moments, string from, string to) =>
        moments.TryGetValue(from, out var start) && moments.TryGetValue(to, out var end) && end > start
            ? Milliseconds(end - start)
            : 0;

    private static List<string> TargetsOf(List<Span> tree, ILookup<string, Span> children) =>
        tree
            .Where(span => IsFetch(span)
                ? !children[span.SpanId].Any(child => !IsBrowser(child))
                : LayerOf(span) == Layer.Other)
            .GroupBy(TargetOf, StringComparer.Ordinal)
            .OrderByDescending(group => group.Sum(span => span.Duration.Ticks))
            .ThenBy(group => group.Key, StringComparer.Ordinal)
            .Take(_targetCount)
            .Select(group => group.Key)
            .ToList();

    private static string TargetOf(Span span)
    {
        var named = span.Attributes.GetValueOrDefault("peer.service")
            ?? span.Attributes.GetValueOrDefault("messaging.destination.name")
            ?? span.Attributes.GetValueOrDefault("server.address");

        if (named is not null)
        {
            return named;
        }

        var url = span.Attributes.GetValueOrDefault("url.full") ?? span.Attributes.GetValueOrDefault("http.url");

        return url is not null && Uri.TryCreate(url, UriKind.Absolute, out var parsed) ? parsed.Host : span.Name;
    }

    private static Layer LayerOf(Span span)
    {
        if (IsBrowser(span))
        {
            return Layer.Browser;
        }

        if (TraceView.IsDatabase(span))
        {
            return Layer.Database;
        }

        return span.Kind is SpanKind.Client or SpanKind.Producer ? Layer.Other : Layer.Backend;
    }

    private static (DateTimeOffset Start, DateTimeOffset End) Clip(Span span, DateTimeOffset from, DateTimeOffset to)
    {
        var start = span.Start < from ? from : span.Start > to ? to : span.Start;
        var end = span.Start + span.Duration;

        end = end > to ? to : end < start ? start : end;

        return (start, end);
    }

    private static double Union(IEnumerable<(DateTimeOffset Start, DateTimeOffset End)> intervals)
    {
        var total = TimeSpan.Zero;
        DateTimeOffset? openStart = null;
        var openEnd = DateTimeOffset.MinValue;

        foreach (var (start, end) in intervals.OrderBy(interval => interval.Start))
        {
            if (openStart is null || start > openEnd)
            {
                if (openStart is not null)
                {
                    total += openEnd - openStart.Value;
                }

                openStart = start;
                openEnd = end;
            }
            else if (end > openEnd)
            {
                openEnd = end;
            }
        }

        if (openStart is not null)
        {
            total += openEnd - openStart.Value;
        }

        return Milliseconds(total);
    }

    private static double Milliseconds(TimeSpan time) => time.TotalMilliseconds;

    /// <summary>The layers a trace's time is split into.</summary>
    private enum Layer
    {
        Browser,
        Network,
        Backend,
        Database,
        Other,
    }

    /// <summary>Milliseconds per layer.</summary>
    private readonly record struct Layers(double Browser, double Network, double Backend, double Database, double Other)
    {
        public static Layers None => default;

        public double Total => Browser + Network + Backend + Database + Other;

        public static Layers Of(Layer layer, double milliseconds) =>
            layer switch
            {
                Layer.Browser => new Layers(milliseconds, 0, 0, 0, 0),
                Layer.Network => new Layers(0, milliseconds, 0, 0, 0),
                Layer.Backend => new Layers(0, 0, milliseconds, 0, 0),
                Layer.Database => new Layers(0, 0, 0, milliseconds, 0),
                _ => new Layers(0, 0, 0, 0, milliseconds),
            };

        public static Layers operator +(Layers left, Layers right) =>
            new(
                left.Browser + right.Browser,
                left.Network + right.Network,
                left.Backend + right.Backend,
                left.Database + right.Database,
                left.Other + right.Other);

        public static Layers operator *(Layers layers, double factor) =>
            new(
                layers.Browser * factor,
                layers.Network * factor,
                layers.Backend * factor,
                layers.Database * factor,
                layers.Other * factor);
    }
}
