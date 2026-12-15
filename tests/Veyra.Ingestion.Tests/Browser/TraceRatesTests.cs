using Veyra.Ingestion.Browser;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>A browser app's rate per action aims at about 30 traces an hour each, within 60 a minute (ADR 0086).</summary>
public class TraceRatesTests
{
    [Fact]
    public void For_BusyAndRareActions_AimAtThirtyAnHourEach()
    {
        var rates = TraceRates.For(new Dictionary<string, double> { ["Save order"] = 600, ["Refund"] = 12 }, null);

        Assert.Equal(0.05, rates.Rates["Save order"], 6);
        Assert.Equal(1, rates.Rates["Refund"], 6);
        Assert.Equal(TraceRates.UnseenRate, rates.DefaultRate);
    }

    [Fact]
    public void For_VeryBusyAction_NeverGoesBelowTheLeastRate()
    {
        var rates = TraceRates.For(new Dictionary<string, double> { ["Search"] = 10_000_000 }, null);

        Assert.Equal(TraceRates.LeastRate, rates.Rates["Search"], 6);
    }

    [Fact]
    public void For_ManyActions_StayWithinSixtyAMinuteTogether()
    {
        // 200 actions at 30 an hour each would be 100 a minute; they are scaled to 60.
        var clicks = Enumerable.Range(0, 200).ToDictionary(index => $"action {index}", _ => 30.0);

        var rates = TraceRates.For(clicks, null);

        var perMinute = clicks.Sum(pair => pair.Value * rates.Rates[pair.Key]) / 60;
        Assert.Equal(TraceRates.MostPerMinute, perMinute, 3);
    }

    [Fact]
    public void For_FixedRate_ServesItForEveryAction()
    {
        var rates = TraceRates.For(new Dictionary<string, double> { ["Save order"] = 600 }, fixedPercent: 2.5);

        Assert.Equal(0.025, rates.DefaultRate, 6);
        Assert.Empty(rates.Rates);
    }

    [Fact]
    public void For_FixedAtZero_SendsOnlyProblems()
    {
        Assert.Equal(0, TraceRates.For(new Dictionary<string, double>(), fixedPercent: 0).DefaultRate);
    }
}
