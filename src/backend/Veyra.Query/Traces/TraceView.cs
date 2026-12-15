using Veyra.Core.Traces;
using Veyra.Query.Logs.Lines;
using Veyra.Query.Traces.Api;

namespace Veyra.Query.Traces;

/// <summary>
/// Puts one trace together for its screen (VEY-67): the spans in the chosen view and the figures of the whole trace,
/// so the browser counts, ranks, and filters nothing.
/// </summary>
internal static class TraceView
{
    /// <summary>Builds the trace's answer.</summary>
    /// <param name="traceId">The trace ID, in lower-case hex.</param>
    /// <param name="spans">Every span that has arrived, at least one.</param>
    /// <param name="errorsOnly">Whether to keep only the failed spans and every span above them.</param>
    /// <returns>The answer.</returns>
    public static TraceResponse Build(string traceId, IReadOnlyList<Span> spans, bool errorsOnly)
    {
        ArgumentNullException.ThrowIfNull(spans);

        var ordered = spans.OrderBy(span => span.Start).ThenBy(span => span.SpanId, StringComparer.Ordinal).ToList();
        var kept = errorsOnly ? FailedAndAbove(ordered) : null;

        var shown = ordered.Where(span => kept is null || kept.Contains(span.SpanId)).ToList();

        return new TraceResponse(traceId, TreeOrder(shown), Summarize(ordered));
    }

    /// <summary>
    /// Orders spans for the waterfall (VEY-68): depth first from each root, children by start. A span whose parent has
    /// not arrived becomes a root of its own, after the real root, so a gap shows where it is (ADR 0014). Pure.
    /// </summary>
    /// <param name="spans">The spans to show, by start.</param>
    /// <returns>The spans, top to bottom, each with its depth and how many children it has.</returns>
    public static IReadOnlyList<SpanResponse> TreeOrder(IReadOnlyList<Span> spans)
    {
        ArgumentNullException.ThrowIfNull(spans);

        var ids = spans.Select(span => span.SpanId).ToHashSet(StringComparer.Ordinal);
        var children = spans
            .Where(span => span.ParentSpanId is not null && ids.Contains(span.ParentSpanId))
            .ToLookup(span => span.ParentSpanId!, StringComparer.Ordinal);
        var tops = spans
            .Where(span => span.ParentSpanId is null || !ids.Contains(span.ParentSpanId))
            .OrderBy(span => span.ParentSpanId is not null)
            .ToList();
        var rows = new List<SpanResponse>(spans.Count);
        var waiting = new Stack<(Span Span, int Depth, FoldResponse? Fold)>();

        for (var index = tops.Count - 1; index >= 0; index--)
        {
            waiting.Push((tops[index], 0, null));
        }

        // A stack instead of recursion, so a very deep trace cannot run out of stack.
        while (waiting.TryPop(out var next))
        {
            var own = children[next.Span.SpanId].ToList();
            rows.Add(Respond(next.Span) with
            {
                Depth = next.Depth,
                Children = own.Count,
                MissingParent = next.Depth == 0 && next.Span.ParentSpanId is not null,
                Fold = next.Fold,
            });

            var shown = FoldRepeats(own, children);

            for (var index = shown.Count - 1; index >= 0; index--)
            {
                waiting.Push((shown[index].Span, next.Depth + 1, shown[index].Fold));
            }
        }

        return rows;
    }

    /// <summary>
    /// One page of the runs a folded row stands for (VEY-166): the span's siblings without children that did the same
    /// thing, the span included. Pure.
    /// </summary>
    /// <param name="spans">Every span of the trace the person may see.</param>
    /// <param name="spanId">Any run of the fold, usually the row's own first run.</param>
    /// <param name="slowestFirst">Whether the slowest runs come first; otherwise they come by start.</param>
    /// <param name="offset">How many runs to pass over.</param>
    /// <param name="limit">The most runs to return.</param>
    /// <returns>The page, or <see langword="null"/> when the trace has no such span.</returns>
    public static SpanRunsResponse? Runs(
        IReadOnlyList<Span> spans,
        string spanId,
        bool slowestFirst,
        int offset,
        int limit)
    {
        ArgumentNullException.ThrowIfNull(spans);

        var span = spans.FirstOrDefault(candidate => candidate.SpanId == spanId);

        if (span is null)
        {
            return null;
        }

        var parents = spans
            .Where(candidate => candidate.ParentSpanId is not null)
            .Select(candidate => candidate.ParentSpanId!)
            .ToHashSet(StringComparer.Ordinal);
        var key = FoldKey(span);
        var runs = span.ParentSpanId is null
            ? [span]
            : spans
                .Where(candidate => candidate.ParentSpanId == span.ParentSpanId
                    && !parents.Contains(candidate.SpanId)
                    && FoldKey(candidate) == key)
                .ToList();
        var ordered = slowestFirst
            ? runs.OrderByDescending(run => run.Duration).ThenBy(run => run.Start)
            : runs.OrderBy(run => run.Start);

        return new SpanRunsResponse(
            runs.Count,
            [.. ordered.ThenBy(run => run.SpanId, StringComparer.Ordinal).Skip(offset).Take(limit).Select(Respond)]);
    }

    // Ten or more children alike and without children of their own become one row, their first run, which says what
    // it stands for; the others are read when the row is opened. A loop of 9,000 queries is then one row, not 9,000.
    private static List<(Span Span, FoldResponse? Fold)> FoldRepeats(
        List<Span> siblings,
        ILookup<string, Span> children)
    {
        var folds = siblings
            .Where(span => !children.Contains(span.SpanId))
            .GroupBy(FoldKey)
            .Where(group => group.Count() >= RepeatThreshold)
            .Select(group => group.ToList())
            .ToList();

        if (folds.Count == 0)
        {
            return [.. siblings.Select(span => (span, (FoldResponse?)null))];
        }

        var first = folds.ToDictionary(runs => runs[0].SpanId, FoldOf, StringComparer.Ordinal);
        var hidden = folds.SelectMany(runs => runs.Skip(1)).Select(run => run.SpanId).ToHashSet(StringComparer.Ordinal);

        return
        [
            .. siblings
                .Where(span => !hidden.Contains(span.SpanId))
                .Select(span => (span, first.GetValueOrDefault(span.SpanId))),
        ];
    }

    private static FoldResponse FoldOf(List<Span> runs)
    {
        var slowest = runs.MaxBy(run => run.Duration)!;

        return new FoldResponse(
            runs.Count,
            runs.Sum(run => run.Duration.TotalMilliseconds),
            Median(runs),
            slowest.Duration.TotalMilliseconds,
            slowest.SpanId,
            runs.Count(run => run.Status == SpanStatus.Error),
            runs.Max(run => run.Start + run.Duration));
    }

    // The lower median, so it is the duration of a run that happened.
    private static double Median(List<Span> runs) =>
        runs.Select(run => run.Duration.TotalMilliseconds).Order().ElementAt((runs.Count - 1) / 2);

    // Runs alike: the same service, kind, and statement, or the same name when the span ran no statement.
    private static (string Service, SpanKind Kind, string What) FoldKey(Span span) =>
        (span.ServiceName, span.Kind, IsDatabase(span) ? StatementOf(span) : span.Name);

    /// <summary>A span as the API answers it.</summary>
    /// <param name="span">The span.</param>
    /// <returns>The answer.</returns>
    public static SpanResponse Respond(Span span) => new(
        span.SpanId,
        span.ParentSpanId,
        span.Name,
        span.Kind,
        span.Start,
        span.Duration.TotalMilliseconds,
        span.Status,
        span.StatusMessage,
        span.ServiceName,
        span.Environment,
        span.HostName,
        Sorted(span.Attributes),
        Sorted(span.ResourceAttributes),
        span.Events,
        span.Links,
        span.Dropped,
        Layer: TimeSplit.LayerName(span));

    // By key, so every screen lists attributes in one order without sorting them itself (VEY-68).
    private static SortedDictionary<string, string> Sorted(IReadOnlyDictionary<string, string> attributes) =>
        new(attributes.ToDictionary(), StringComparer.Ordinal);

    private static TraceSummaryResponse Summarize(List<Span> spans)
    {
        var ids = spans.Select(span => span.SpanId).ToHashSet(StringComparer.Ordinal);
        var start = spans.Min(span => span.Start);
        var end = spans.Max(span => span.Start + span.Duration);
        var orphans = spans.Where(span => span.ParentSpanId is not null && !ids.Contains(span.ParentSpanId)).ToList();

        return new TraceSummaryResponse(
            start,
            (end - start).TotalMilliseconds,
            spans.Count,
            spans.Count(span => span.Status == SpanStatus.Error),
            orphans.Count,
            [
                .. orphans
                    .Select(span => span.ServiceName)
                    .Distinct(StringComparer.Ordinal)
                    .Order(StringComparer.Ordinal),
            ],
            [
                .. spans
                    .GroupBy(span => span.ServiceName, StringComparer.Ordinal)
                    .OrderByDescending(group => group.Count())
                    .ThenBy(group => group.Key, StringComparer.Ordinal)
                    .Select(group => new TraceShareResponse(group.Key, group.Count())),
            ],
            CriticalPath(spans),
            Cause(spans)?.SpanId,
            Repeats(spans),
            Diagnose(spans),
            TimeSplit.Of(spans));
    }

    /// <summary>
    /// What a failed trace's error means (VEY-217): the first known error in the cause's exceptions or status
    /// message, then in those of the other failed spans, deepest first. A request often wraps the error below it in an
    /// exception of its own, so the span that ran the failing call usually holds the words the catalogue knows.
    /// </summary>
    /// <param name="spans">The trace's spans.</param>
    /// <returns>The diagnosis, or null when no failed span carries a known error.</returns>
    internal static TraceDiagnosisResponse? Diagnose(List<Span> spans)
    {
        var cause = Cause(spans);
        var failed = spans
            .Where(span => span.Status == SpanStatus.Error)
            .OrderByDescending(span => span == cause)
            .ThenByDescending(span => span.Start);

        foreach (var span in failed)
        {
            var texts = span.Events
                .Where(happened => happened.Name == "exception")
                .Select(happened => happened.Attributes)
                .Append(new Dictionary<string, string> { ["exception.message"] = span.StatusMessage ?? string.Empty });

            foreach (var attributes in texts)
            {
                if (LineDiagnoses.Find(string.Empty, attributes) is { } known)
                {
                    return new TraceDiagnosisResponse(known.Id, known.Headline, known.Meaning, known.Fix, span.SpanId);
                }
            }
        }

        return null;
    }

    /// <summary>
    /// The N+1s of a trace (VEY-99): database client spans with the same statement under one parent, ten or more of
    /// them, the longest together first. Read from the spans already in hand, so it costs the trace's budget nothing.
    /// </summary>
    /// <param name="spans">The trace's spans, by start.</param>
    /// <returns>The repeats.</returns>
    internal static List<RepeatResponse> Repeats(List<Span> spans) =>
        spans
            .Where(span => span.Kind == SpanKind.Client && span.ParentSpanId is not null && IsDatabase(span))
            .GroupBy(span => (Parent: span.ParentSpanId!, Statement: StatementOf(span)))
            .Where(group => group.Count() >= RepeatThreshold)
            .Select(group =>
            {
                var runs = group.ToList();
                var fold = FoldOf(runs);

                return new RepeatResponse(
                    group.Key.Parent,
                    group.Key.Statement,
                    fold.Count,
                    fold.TotalMs,
                    fold.MedianMs,
                    fold.MaxMs,
                    runs[0].SpanId,
                    fold.SlowestSpanId,
                    runs[0].ResourceAttributes.GetValueOrDefault("telemetry.sdk.language"),
                    runs[0].Attributes.GetValueOrDefault("db.system.name")
                        ?? runs[0].Attributes.GetValueOrDefault("db.system"));
            })
            .OrderByDescending(repeat => repeat.TotalMs)
            .ThenBy(repeat => repeat.Statement, StringComparer.Ordinal)
            .ToList();

    /// <summary>How many runs of one statement under one span make an N+1.</summary>
    internal const int RepeatThreshold = 10;

    /// <summary>The attributes that mark a client span as a database call, in the old and new conventions.</summary>
    private static readonly string[] _databaseKeys =
        ["db.query.summary", "db.query.text", "db.statement", "db.system.name", "db.system", "db.operation.name"];

    internal static bool IsDatabase(Span span) => _databaseKeys.Any(span.Attributes.ContainsKey);

    /// <summary>What a database span ran, named as the trace names it, the shortest form first.</summary>
    internal static string StatementOf(Span span) =>
        span.Attributes.GetValueOrDefault("db.query.summary")
        ?? span.Attributes.GetValueOrDefault("db.query.text")
        ?? span.Attributes.GetValueOrDefault("db.statement")
        ?? span.Name;

    // From the end of each span on the path, the children that finished before the time reached so far, newest first;
    // a child that overlaps work on the path is left out, since making it faster would not have helped.
    internal static List<string> CriticalPath(List<Span> spans)
    {
        var children = spans
            .Where(span => span.ParentSpanId is not null)
            .ToLookup(span => span.ParentSpanId!, StringComparer.Ordinal);
        var path = new List<string>();
        var root = spans.FirstOrDefault(span => span.ParentSpanId is null) ?? spans[0];
        var waiting = new Stack<Span>([root]);

        while (waiting.TryPop(out var span))
        {
            path.Add(span.SpanId);
            var reached = span.Start + span.Duration;

            foreach (var child in children[span.SpanId].OrderByDescending(child => child.Start + child.Duration))
            {
                if (child.Start + child.Duration <= reached)
                {
                    waiting.Push(child);
                    reached = child.Start;
                }
            }
        }

        return path;
    }

    // The failed span none of whose children failed: the cause rather than the requests that passed it on. Spans with
    // an exception come first, because an exception explains more than a bare "timeout" on the call below it.
    internal static Span? Cause(List<Span> spans)
    {
        var failed = spans.Where(span => span.Status == SpanStatus.Error).ToList();
        var explained = failed.Where(span => span.Events.Any(e => e.Name == "exception")).ToList();
        var pool = explained.Count > 0 ? explained : failed;
        var parents = pool.Select(span => span.ParentSpanId).ToHashSet(StringComparer.Ordinal);

        return pool.FirstOrDefault(span => !parents.Contains(span.SpanId)) ?? pool.FirstOrDefault();
    }

    // The failed spans and every span above them, so "errors only" keeps the path to each failure.
    private static HashSet<string> FailedAndAbove(List<Span> spans)
    {
        var byId = spans.ToDictionary(span => span.SpanId, StringComparer.Ordinal);
        var kept = new HashSet<string>(StringComparer.Ordinal);

        foreach (var failed in spans.Where(span => span.Status == SpanStatus.Error))
        {
            for (var current = failed; current is not null && kept.Add(current.SpanId);)
            {
                current = current.ParentSpanId is { } parent ? byId.GetValueOrDefault(parent) : null;
            }
        }

        return kept;
    }
}
