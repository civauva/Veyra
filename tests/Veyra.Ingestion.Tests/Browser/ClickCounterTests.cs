using Google.Protobuf;
using Microsoft.Extensions.Time.Testing;
using OpenTelemetry.Proto.Collector.Trace.V1;
using OpenTelemetry.Proto.Common.V1;
using OpenTelemetry.Proto.Trace.V1;
using Veyra.Ingestion.Browser;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>Veyra counts what rules caught and estimates each action's clicks from the traces it gets (ADR 0086).</summary>
public class ClickCounterTests
{
    private static readonly Guid _app = Guid.NewGuid();

    [Fact]
    public void Observe_CaughtClicks_CountPerRuleUntilTaken()
    {
        var counter = new ClickCounter(new FakeTimeProvider());
        var rule = Guid.NewGuid();

        counter.Observe(_app, Request(Root(("veyra.catch", rule.ToString())), Root(("veyra.catch", rule.ToString()))));

        Assert.Equal(2, counter.TakeCaught()[rule]);
        Assert.Empty(counter.TakeCaught());
    }

    [Fact]
    public void Observe_ManyMadeUpRules_KeepsNoMoreThanItsBound()
    {
        var counter = new ClickCounter(new FakeTimeProvider());
        var spans = Enumerable.Range(0, ClickCounter.MostCaught + 50)
            .Select(_ => Root(("veyra.catch", Guid.NewGuid().ToString())))
            .ToArray();

        counter.Observe(_app, Request(spans));

        Assert.Equal(ClickCounter.MostCaught, counter.TakeCaught().Count);
    }

    [Fact]
    public void Observe_ChildSpanWithACatch_IsNotCountedTwice()
    {
        var counter = new ClickCounter(new FakeTimeProvider());
        var rule = Guid.NewGuid();
        var child = Root(("veyra.catch", rule.ToString()));
        child.ParentSpanId = ByteString.CopyFrom(new byte[8] { 1, 2, 3, 4, 5, 6, 7, 8 });

        counter.Observe(_app, Request(Root(("veyra.catch", rule.ToString())), child));

        Assert.Equal(1, counter.TakeCaught()[rule]);
    }

    [Fact]
    public void ClicksPerHour_SampledClicks_StandForOneOverTheirRate()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 12, 15, 12, 0, 0, TimeSpan.Zero));
        var counter = new ClickCounter(clock);

        // Over the last hour, 30 clicks kept at 5%: 600 clicks an hour.
        for (var minute = 0; minute < 60; minute++)
        {
            if (minute % 2 == 1)
            {
                counter.Observe(_app, Request(Sampled("Save order", 0.05)));
            }

            clock.Advance(TimeSpan.FromMinutes(1));
        }

        Assert.Equal(600, counter.ClicksPerHour(_app)["Save order"], 3);
        Assert.Empty(counter.ClicksPerHour(Guid.NewGuid()));
    }

    [Fact]
    public void ClicksPerHour_ClicksOlderThanAnHour_AreForgotten()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 12, 15, 12, 0, 0, TimeSpan.Zero));
        var counter = new ClickCounter(clock);
        counter.Observe(_app, Request(Sampled("Save order", 0.5)));

        clock.Advance(TimeSpan.FromMinutes(61));

        Assert.False(counter.ClicksPerHour(_app).ContainsKey("Save order"));
    }

    [Fact]
    public void ClicksPerHour_ShortlyAfterAStart_ScalesWhatItSawToAnHour()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 12, 15, 12, 0, 0, TimeSpan.Zero));
        var counter = new ClickCounter(clock);

        // 10 clicks at 100% in the first 20 minutes Veyra ran: about 30 an hour.
        for (var minute = 0; minute < 20; minute++)
        {
            if (minute % 2 == 0)
            {
                counter.Observe(_app, Request(Sampled("Refund", 1)));
            }

            clock.Advance(TimeSpan.FromMinutes(1));
        }

        Assert.Equal(30, counter.ClicksPerHour(_app)["Refund"], 3);
    }

    [Fact]
    public void Observe_ProblemsAndCaughtClicks_AreNotCountedAsTraffic()
    {
        var counter = new ClickCounter(new FakeTimeProvider());

        counter.Observe(
            _app,
            Request(Root(("veyra.action", "Save order"), ("veyra.sample.reason", "problem"), ("veyra.sample.rate", "1"))));

        Assert.Empty(counter.ClicksPerHour(_app));
    }

    private static Span Sampled(string action, double rate)
    {
        var span = Root(("veyra.action", action), ("veyra.sample.reason", "rate"));
        span.Attributes.Add(new KeyValue { Key = "veyra.sample.rate", Value = new AnyValue { DoubleValue = rate } });

        return span;
    }

    private static Span Root(params (string Key, string Value)[] attributes)
    {
        var span = new Span { Name = "click" };

        foreach (var (key, value) in attributes)
        {
            span.Attributes.Add(new KeyValue { Key = key, Value = new AnyValue { StringValue = value } });
        }

        return span;
    }

    private static ExportTraceServiceRequest Request(params Span[] spans)
    {
        var scope = new ScopeSpans();
        scope.Spans.AddRange(spans);
        var resource = new ResourceSpans();
        resource.ScopeSpans.Add(scope);
        var request = new ExportTraceServiceRequest();
        request.ResourceSpans.Add(resource);

        return request;
    }
}
