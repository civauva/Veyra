namespace Veyra.Query.Metrics;

/// <summary>
/// The limits of a service's open request alerts (VEY-201): the latency alert's p95 and the error alert's share. A
/// route at or past one is behind that alert, so the Routes list shows it first and says why.
/// </summary>
/// <param name="P95Seconds">The open latency alert's threshold, in seconds; null when none is open.</param>
/// <param name="ErrorRatio">The open error alert's threshold, from 0 to 1; null when none is open.</param>
public sealed record RouteLimits(double? P95Seconds, double? ErrorRatio)
{
    /// <summary>The mark of a route at or past the latency alert's threshold.</summary>
    public const string Slow = "slow";

    /// <summary>The mark of a route whose 5xx share is at or past the error alert's threshold.</summary>
    public const string Errors = "errors";

    // Query cannot see the Alerting module's rule catalog, so the two rules are named by their IDs, as ThingAreas does.
    private const string _latencyRule = "latency-p95";
    private const string _errorRule = "error-rate";

    /// <summary>No open request alert: no route is marked.</summary>
    public static RouteLimits None { get; } = new(null, null);

    /// <summary>
    /// The limits of a service's open alerts: the lowest threshold of each kind, so a route behind any of them is
    /// marked. Pure.
    /// </summary>
    /// <param name="open">The service's open alerts, as rule and threshold; others are passed over.</param>
    /// <returns>The limits.</returns>
    public static RouteLimits Of(IEnumerable<(string Rule, double Threshold)> open)
    {
        ArgumentNullException.ThrowIfNull(open);

        var alerts = open.ToList();

        double? Lowest(string rule) =>
            alerts.Where(alert => alert.Rule == rule).Select(alert => (double?)alert.Threshold).Min();

        return new(Lowest(_latencyRule), Lowest(_errorRule));
    }

    /// <summary>What marks a route earns against these limits, the worse first.</summary>
    /// <param name="p95Seconds">The route's 95th percentile, in seconds.</param>
    /// <param name="errorRatio">The route's 5xx share.</param>
    /// <returns>The marks, empty when it is within both.</returns>
    public IReadOnlyList<string> MarksOf(double? p95Seconds, double? errorRatio)
    {
        var marks = new List<string>(2);

        if (ErrorRatio is { } errors && errorRatio >= errors)
        {
            marks.Add(Errors);
        }

        if (P95Seconds is { } slow && p95Seconds >= slow)
        {
            marks.Add(Slow);
        }

        return marks;
    }
}
