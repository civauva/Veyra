using Veyra.Core.Metrics;
using Veyra.Query.Metrics.Api;

namespace Veyra.Query.Metrics;

/// <summary>
/// A browser app's Core Web Vitals over a window (ADR 0042): the 75th percentile of each, as Google rates a site, for
/// the whole app and per page, from the <c>web_vitals.*</c> histograms its visitors sent.
/// </summary>
internal static class WebVitals
{
    /// <summary>The metrics read, in the order the screen shows them.</summary>
    public static readonly IReadOnlyList<string> Names =
        ["web_vitals.lcp", "web_vitals.inp", "web_vitals.cls", "web_vitals.ttfb"];

    /// <summary>The most pages answered, those with the most page loads.</summary>
    public const int MaxPages = 50;

    // The percentile Google rates a site by: three of four visits are at least this good.
    private const double _percentile = 0.75;

    /// <summary>Each vital's short name, unit, and the thresholds of good and poor, as web.dev defines them.</summary>
    private static readonly Dictionary<string, (string Label, string Unit, double Good, double Poor)> _vitals = new()
    {
        ["web_vitals.lcp"] = ("LCP", "ms", 2500, 4000),
        ["web_vitals.inp"] = ("INP", "ms", 200, 500),
        ["web_vitals.cls"] = ("CLS", "1", 0.1, 0.25),
        ["web_vitals.ttfb"] = ("TTFB", "ms", 800, 1800),
    };

    /// <summary>Builds the vitals of the app and of its busiest pages.</summary>
    /// <param name="data">The app's <c>web_vitals.*</c> series and their buckets over the window.</param>
    /// <returns>The vitals; empty lists when the app sent none.</returns>
    public static WebVitalsResponse Build(SeriesData data)
    {
        ArgumentNullException.ThrowIfNull(data);

        // What each series recorded in the window, added up per metric and page.
        var byPage = new Dictionary<(string Name, string Page), Distribution>();

        foreach (var series in data.Series.Where(one => _vitals.ContainsKey(one.Name)))
        {
            // The baseline bucket before the window can count as a series' start; only the window's buckets count.
            var recorded = Total(data.Increases([series])
                .Where(increase => increase.Key >= data.Window.Start)
                .Select(increase => increase.Value));

            if (recorded is null)
            {
                continue;
            }

            var key = (series.Name, PageOf(series));
            byPage[key] = byPage.TryGetValue(key, out var earlier) ? earlier.Add(recorded) : recorded;
        }

        var app = Names
            .Select(name => Vital(name, Total(byPage.Where(entry => entry.Key.Name == name).Select(entry => entry.Value))))
            .Where(vital => vital.Count > 0)
            .ToList();

        var pages = byPage
            .GroupBy(entry => entry.Key.Page, StringComparer.Ordinal)
            .Select(page =>
            {
                var vitals = Names
                    .Select(name => page.FirstOrDefault(entry => entry.Key.Name == name).Value is { } distribution
                        ? Vital(name, distribution)
                        : null)
                    .OfType<WebVitalResponse>()
                    .ToList();

                return new WebVitalsPageResponse(page.Key, vitals.Max(vital => vital.Count), vitals);
            })
            .OrderByDescending(page => page.Loads)
            .ThenBy(page => page.Page, StringComparer.Ordinal)
            .Take(MaxPages)
            .ToList();

        return new WebVitalsResponse(app, pages);
    }

    /// <summary>The rating of a value of a vital, by Google's thresholds.</summary>
    /// <param name="name">The metric, such as <c>web_vitals.lcp</c>.</param>
    /// <param name="value">The 75th percentile.</param>
    /// <returns>Good, needs improvement, or poor.</returns>
    public static WebVitalRating Rate(string name, double value)
    {
        var (_, _, good, poor) = _vitals[name];

        return value <= good ? WebVitalRating.Good : value <= poor ? WebVitalRating.NeedsImprovement : WebVitalRating.Poor;
    }

    private static WebVitalResponse Vital(string name, Distribution? distribution)
    {
        var (label, unit, _, _) = _vitals[name];
        var p75 = distribution?.Quantile(_percentile);

        return new WebVitalResponse(
            label,
            unit,
            p75,
            p75 is { } value ? Rate(name, value) : null,
            distribution?.Count ?? 0);
    }

    /// <summary>The page of a series: its route template when the app sends one, else its path.</summary>
    private static string PageOf(MetricSeries series) =>
        series.Attributes.GetValueOrDefault("url.template") is { Length: > 0 } template ? template
        : series.Attributes.GetValueOrDefault("url.path") is { Length: > 0 } path ? path
        : "(every page)";

    private static Distribution? Total(IEnumerable<Distribution> distributions)
    {
        Distribution? total = null;

        foreach (var distribution in distributions)
        {
            total = total is null ? distribution : total.Add(distribution);
        }

        return total is { Count: > 0 } ? total : null;
    }
}
