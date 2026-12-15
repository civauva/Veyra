using System.Globalization;
using Veyra.Core.Traces;
using Veyra.Query.Traces;

namespace Veyra.Query.Tests.Traces;

/// <summary>A browser app's actions, each with its time split at p50 and p95 (ADR 0086).</summary>
public class ActionsViewTests
{
    private static readonly DateTimeOffset _start = new(2026, 12, 15, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Build_SampledClicks_SplitTheTypicalAndTheSlowOnes()
    {
        // 40 clicks of Save order at 5%: a second of browser and 1 to 40 times 10 ms of database.
        var spans = Enumerable.Range(1, 40)
            .SelectMany(index => Click(index, "Save order", 1000, databaseMs: index * 10, reason: "rate", rate: 0.05))
            .ToList();

        var view = ActionsView.Build(spans, maxTraces: 200);
        var action = Assert.Single(view.Actions);

        Assert.True(view.Sampled);
        Assert.Equal(1, view.EnoughFor);
        Assert.Equal(
            ("Save order", "/orders/{id}", 40, 800.0),
            (action.Action, action.Route, action.Traces, action.Clicks));
        Assert.True(action.Enough);

        // The typical clicks sit around 20 × 10 ms of database, the slow ones around 37.
        Assert.InRange(action.P50!.DatabaseMs, 180, 220);
        Assert.InRange(action.P95!.DatabaseMs, 360, 400);
        Assert.InRange(action.P50.TotalMs, 1180, 1220);
        Assert.Equal(Trace(40), action.SlowestTraceId);
    }

    [Fact]
    public void Build_ProblemsBesideSampledClicks_AreLeftOutOfTheSplit()
    {
        var spans = Enumerable.Range(1, 20)
            .SelectMany(index => Click(index, "Save order", 500, databaseMs: 100, reason: "rate", rate: 0.5))
            .Concat(Click(99, "Save order", 9000, databaseMs: 8000, reason: "problem", rate: 1))
            .ToList();

        var action = Assert.Single(ActionsView.Build(spans, maxTraces: 200).Actions);

        Assert.Equal(21, action.Traces);
        Assert.Equal(40, action.Clicks, 3);
        Assert.Equal(600, action.P95!.TotalMs, 3);
    }

    [Fact]
    public void Build_OnlyProblems_SplitsThemAndSaysSo()
    {
        var spans = Enumerable.Range(1, 20)
            .SelectMany(index => Click(index, "Save order", 3000, databaseMs: 100, reason: "problem", rate: 1))
            .ToList();

        var view = ActionsView.Build(spans, maxTraces: 200);

        Assert.False(view.Sampled);
        Assert.NotNull(Assert.Single(view.Actions).P50);
    }

    [Fact]
    public void Build_TooFewClicks_GiveNoSplit()
    {
        var spans = Enumerable.Range(1, 19)
            .SelectMany(index => Click(index, "Refund", 500, databaseMs: 100, reason: "rate", rate: 1))
            .ToList();

        var view = ActionsView.Build(spans, maxTraces: 200);
        var action = Assert.Single(view.Actions);

        Assert.False(action.Enough);
        Assert.Null(action.P50);
        Assert.Null(action.P95);
        Assert.Equal(0, view.EnoughFor);
    }

    [Fact]
    public void Build_SeveralActions_MostClickedFirst()
    {
        var spans = Click(1, "Refund", 500, 10, "rate", 1)
            .Concat(Click(2, "Save order", 500, 10, "rate", 0.1))
            .Concat(Click(3, "Open order", 500, 10, "rate", 0.5))
            .ToList();

        var view = ActionsView.Build(spans, maxTraces: 200);

        Assert.Equal(["Save order", "Open order", "Refund"], view.Actions.Select(action => action.Action));
        Assert.Equal((3, 200), (view.Traces, view.MaxTraces));
    }

    private static string Trace(int index) => index.ToString("x32", CultureInfo.InvariantCulture);

    private static Span[] Click(int index, string action, double totalMs, double databaseMs, string reason, double rate)
    {
        var trace = Trace(index);
        var at = _start.AddMinutes(index);

        // The click is the browser's time and then the call; the server is all database.
        return
        [
            Make(trace, "c", null, SpanKind.Internal, at, totalMs + databaseMs, browser: true, attributes:
            [
                ("veyra.action", action),
                ("url.template", "/orders/{id}"),
                ("veyra.sample.reason", reason),
                ("veyra.sample.rate", rate.ToString(CultureInfo.InvariantCulture)),
            ]),
            Make(trace, "f", "c", SpanKind.Client, at, databaseMs, browser: true, attributes:
            [
                ("http.request.method", "POST"),
            ]),
            Make(trace, "s", "f", SpanKind.Server, at, databaseMs, browser: false, attributes: []),
            Make(trace, "q", "s", SpanKind.Client, at, databaseMs, browser: false, attributes:
            [
                ("db.system.name", "postgresql"),
            ]),
        ];
    }

    private static Span Make(
        string trace,
        string id,
        string? parent,
        SpanKind kind,
        DateTimeOffset start,
        double durationMs,
        bool browser,
        (string Key, string Value)[] attributes) =>
        new(
            trace,
            id,
            parent,
            id,
            kind,
            start,
            TimeSpan.FromMilliseconds(durationMs),
            SpanStatus.Unset,
            null,
            browser ? "shop-web" : "shop-api",
            "production",
            null,
            attributes.ToDictionary(pair => pair.Key, pair => pair.Value),
            new Dictionary<string, string> { ["telemetry.sdk.language"] = browser ? "webjs" : "dotnet" },
            [],
            [],
            new SpanDropped(0, 0, 0));
}
