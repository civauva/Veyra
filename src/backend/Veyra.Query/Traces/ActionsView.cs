using System.Globalization;
using Veyra.Core.Traces;
using Veyra.Query.Traces.Api;

namespace Veyra.Query.Traces;

/// <summary>
/// A browser app's actions with where their time went (ADR 0086): each click trace split by layer, grouped by action,
/// and the splits of a typical and a slow click, each click weighted by the sample rate it was kept at. Pure.
/// </summary>
internal static class ActionsView
{
    /// <summary>How many click traces the read takes, the newest first.</summary>
    public const int MaxTraces = 200;

    /// <summary>How many counted clicks an action needs for a split.</summary>
    public const int EnoughClicks = 20;

    /// <summary>The attribute that says why a browser kept a trace: <c>problem</c>, <c>rate</c>, or <c>catch</c>.</summary>
    public const string ReasonKey = "veyra.sample.reason";

    /// <summary>The attribute that says at what rate, from 0 to 1, a browser kept a trace.</summary>
    public const string RateKey = "veyra.sample.rate";

    /// <summary>Builds the answer from the spans of the click traces read.</summary>
    /// <param name="spans">Every span of the traces read.</param>
    /// <param name="maxTraces">The most traces the read took.</param>
    /// <returns>The actions.</returns>
    public static ActionsResponse Build(IReadOnlyList<Span> spans, int maxTraces)
    {
        ArgumentNullException.ThrowIfNull(spans);

        var clicks = spans
            .GroupBy(span => span.TraceId, StringComparer.Ordinal)
            .Select(trace => ClickOf(trace.ToList()))
            .OfType<Click>()
            .ToList();

        // Clicks kept by the rate stand for every click; failed, slow, and caught ones are chosen, so they count only
        // when the app sent nothing else.
        var sampled = clicks.Any(click => click.Reason == "rate");
        var actions = clicks
            .GroupBy(click => click.Action, StringComparer.Ordinal)
            .Select(group => ActionOf(group.Key, group.ToList(), sampled))
            .OrderByDescending(action => action.Clicks)
            .ThenBy(action => action.Action, StringComparer.Ordinal)
            .ToList();

        return new ActionsResponse(actions, clicks.Count, maxTraces, sampled, actions.Count(action => action.Enough));
    }

    private static Click? ClickOf(List<Span> spans)
    {
        var root = spans
            .Where(span => span.ParentSpanId is null && TimeSplit.IsBrowser(span))
            .MaxBy(span => span.Duration);

        if (root is null || TimeSplit.Of(spans) is not { } split)
        {
            return null;
        }

        var rate = double.TryParse(
            root.Attributes.GetValueOrDefault(RateKey),
            NumberStyles.Float,
            CultureInfo.InvariantCulture,
            out var parsed) && parsed is > 0 and <= 1
            ? parsed
            : 1;

        return new Click(
            root.TraceId,
            root.Start,
            split.Action ?? root.Name,
            root.Attributes.GetValueOrDefault("url.template") ?? root.Attributes.GetValueOrDefault("url.path"),
            root.Attributes.GetValueOrDefault(ReasonKey) ?? "problem",
            rate,
            new SplitShareResponse(
                split.TotalMs,
                split.BrowserMs,
                split.NetworkMs,
                split.BackendMs,
                split.DatabaseMs,
                split.OtherMs));
    }

    private static ActionResponse ActionOf(string action, List<Click> clicks, bool sampled)
    {
        var counted = clicks.Where(click => !sampled || click.Reason == "rate").ToList();
        var weighted = counted
            .Select(click => (click.Split, Weight: sampled ? 1 / click.Rate : 1))
            .OrderBy(entry => entry.Split.TotalMs)
            .ToList();
        var enough = counted.Count >= EnoughClicks;
        var slowest = clicks.MaxBy(click => click.Split.TotalMs)!;
        var route = clicks
            .Where(click => click.Route is not null)
            .GroupBy(click => click.Route!, StringComparer.Ordinal)
            .OrderByDescending(group => group.Count())
            .ThenBy(group => group.Key, StringComparer.Ordinal)
            .FirstOrDefault()?.Key;

        // A chosen click stands for itself; every click kept by the rate for as many as the rate says.
        var estimated = clicks.Sum(click => click.Reason == "rate" ? 1 / click.Rate : sampled ? 0 : 1);

        return new ActionResponse(
            action,
            route,
            clicks.Count,
            Math.Round(estimated, 3),
            enough,
            enough ? Band(weighted, 0.45, 0.55) : null,
            enough ? Band(weighted, 0.90, 0.99) : null,
            slowest.TraceId,
            slowest.Start);
    }

    /// <summary>
    /// The average split of the clicks whose weighted rank falls between two percentiles; the click nearest the middle
    /// when none does.
    /// </summary>
    private static SplitShareResponse Band(List<(SplitShareResponse Split, double Weight)> sorted, double low, double high)
    {
        var total = sorted.Sum(entry => entry.Weight);
        var reached = 0.0;
        var middle = (low + high) / 2;
        var inside = new List<(SplitShareResponse Split, double Weight)>();
        var nearest = sorted[0];
        var nearestDistance = double.MaxValue;

        foreach (var entry in sorted)
        {
            var rank = (reached + (entry.Weight / 2)) / total;
            reached += entry.Weight;

            if (rank >= low && rank <= high)
            {
                inside.Add(entry);
            }

            if (Math.Abs(rank - middle) < nearestDistance)
            {
                nearestDistance = Math.Abs(rank - middle);
                nearest = entry;
            }
        }

        if (inside.Count == 0)
        {
            inside.Add(nearest);
        }

        var weight = inside.Sum(entry => entry.Weight);

        double Average(Func<SplitShareResponse, double> part) =>
            Math.Round(inside.Sum(entry => part(entry.Split) * entry.Weight) / weight, 3);

        return new SplitShareResponse(
            Average(split => split.TotalMs),
            Average(split => split.BrowserMs),
            Average(split => split.NetworkMs),
            Average(split => split.BackendMs),
            Average(split => split.DatabaseMs),
            Average(split => split.OtherMs));
    }

    /// <summary>One click trace, split.</summary>
    private sealed record Click(
        string TraceId,
        DateTimeOffset Start,
        string Action,
        string? Route,
        string Reason,
        double Rate,
        SplitShareResponse Split);
}
