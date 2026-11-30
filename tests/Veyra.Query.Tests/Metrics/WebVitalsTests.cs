using Veyra.Core.Metrics;
using Veyra.Query.Metrics;
using Veyra.Query.Metrics.Api;

namespace Veyra.Query.Tests.Metrics;

/// <summary>
/// A browser app's Core Web Vitals (ADR 0042): the 75th percentile of what its visitors recorded in the window, per
/// app and per page, rated as Google rates a site.
/// </summary>
public class WebVitalsTests
{
    private static readonly DateTimeOffset _start = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    private static readonly double[] _lcpBounds = [2500, 4000, 6000];

    [Fact]
    public void Build_TwoPages_GivesEachItsP75AndRatingAndTheAppBoth()
    {
        var data = Data(
            ("web_vitals.lcp", "/vehicles/{id}", [6, 3, 1, 0]),
            ("web_vitals.lcp", "/drivers", [10, 0, 0, 0]));

        var vitals = WebVitals.Build(data);

        var app = Assert.Single(vitals.App);
        Assert.Equal("LCP", app.Name);
        Assert.Equal(20, app.Count);
        Assert.Equal(2343.75, app.P75!.Value, 2);
        Assert.Equal(WebVitalRating.Good, app.Rating);
        Assert.Equal(["/drivers", "/vehicles/{id}"], vitals.Pages.Select(page => page.Page));
        var vehicles = vitals.Pages.Single(page => page.Page == "/vehicles/{id}").Vitals.Single();
        Assert.Equal(3250, vehicles.P75!.Value, 2);
        Assert.Equal(WebVitalRating.NeedsImprovement, vehicles.Rating);
    }

    [Fact]
    public void Build_PagesByLoads_MostFirst()
    {
        var data = Data(
            ("web_vitals.lcp", "/few", [1, 0, 0, 0]),
            ("web_vitals.lcp", "/many", [0, 0, 9, 0]));

        var vitals = WebVitals.Build(data);

        Assert.Equal(["/many", "/few"], vitals.Pages.Select(page => page.Page));
        Assert.Equal(WebVitalRating.Poor, vitals.Pages[0].Vitals[0].Rating);
    }

    [Fact]
    public void Build_NoVitals_IsEmpty()
    {
        var vitals = WebVitals.Build(SeriesData.Empty(Window()));

        Assert.Empty(vitals.App);
        Assert.Empty(vitals.Pages);
    }

    [Theory]
    [InlineData("web_vitals.cls", 0.1, WebVitalRating.Good)]
    [InlineData("web_vitals.cls", 0.2, WebVitalRating.NeedsImprovement)]
    [InlineData("web_vitals.inp", 501, WebVitalRating.Poor)]
    [InlineData("web_vitals.ttfb", 800, WebVitalRating.Good)]
    public void Rate_Value_FollowsGooglesThresholds(string name, double value, WebVitalRating rating)
    {
        Assert.Equal(rating, WebVitals.Rate(name, value));
    }

    private static MetricWindow Window() => new("1h", _start, _start.AddHours(1), TimeSpan.FromMinutes(1));

    /// <summary>Series that each grew from nothing, in the baseline bucket, to the given counts in the window.</summary>
    private static SeriesData Data(params (string Name, string Page, long[] Counts)[] grown)
    {
        var window = Window();
        var series = new List<MetricSeries>();
        var buckets = new Dictionary<long, IReadOnlyList<MetricBucket>>();

        for (var index = 0; index < grown.Length; index++)
        {
            var (name, page, counts) = grown[index];
            var one = new MetricSeries(
                index + 1,
                name,
                MetricKind.Histogram,
                "ms",
                string.Empty,
                MetricTemporality.Cumulative,
                false,
                "shop-web",
                "production",
                null,
                new Dictionary<string, string> { ["service.name"] = "shop-web" },
                new Dictionary<string, string> { ["url.template"] = page },
                _start.AddDays(-1),
                _start.AddMinutes(30));

            series.Add(one);
            buckets[one.Id] =
            [
                Bucket(one.Id, window.ReadStart, [0, 0, 0, 0]),
                Bucket(one.Id, _start.AddMinutes(10), counts),
            ];
        }

        return new SeriesData(window, series, buckets);
    }

    private static MetricBucket Bucket(long series, DateTimeOffset start, long[] counts) => new(
        series,
        start,
        1,
        null,
        null,
        start.AddSeconds(30),
        _start.AddDays(-1),
        null,
        new HistogramValue(counts.Sum(), null, null, null, _lcpBounds, counts));
}
