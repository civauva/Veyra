using Veyra.Core.Alerts;

namespace Veyra.Alerting.MetricRules;

/// <summary>
/// Turns a measurement into a level with up to three thresholds, one per level (ADR 0061), and hysteresis: a level is
/// raised when its threshold is reached, and once held it stays until the measurement is clearly past the threshold
/// again, so a value that hovers around a threshold does not open and close an alert every evaluation. A level without
/// a threshold is never raised, so an alert climbs and eases through the levels the rule has.
/// </summary>
internal static class Thresholds
{
    // The worst first: the first level whose threshold holds wins.
    private static readonly AlertSeverity[] _worstFirst =
        [AlertSeverity.Critical, AlertSeverity.Warning, AlertSeverity.Advice];

    /// <summary>For measurements where higher is worse, with a warning and a critical threshold.</summary>
    /// <param name="value">The measurement.</param>
    /// <param name="current">The level held now, or <see langword="null"/> when no alert is open.</param>
    /// <param name="warning">The value from which a warning is raised.</param>
    /// <param name="critical">The value from which a critical alert is raised.</param>
    /// <param name="clearsBelow">The value below which a held level with the given threshold ends.</param>
    /// <returns>The level, or <see langword="null"/> when no alert should be open.</returns>
    public static AlertSeverity? Rising(
        double value,
        AlertSeverity? current,
        double warning,
        double critical,
        Func<double, double> clearsBelow) =>
        Rising(value, current, null, warning, critical, clearsBelow);

    /// <summary>For measurements where higher is worse, such as a share of a disk in use.</summary>
    /// <param name="value">The measurement.</param>
    /// <param name="current">The level held now, or <see langword="null"/> when no alert is open.</param>
    /// <param name="advice">
    /// The value from which advice is raised; <see langword="null"/> when the rule has none.
    /// </param>
    /// <param name="warning">The value from which a warning is raised; <see langword="null"/> for none.</param>
    /// <param name="critical">The value from which a critical alert is raised; <see langword="null"/> for none.</param>
    /// <param name="clearsBelow">The value below which a held level with the given threshold ends.</param>
    /// <returns>The level, or <see langword="null"/> when no alert should be open.</returns>
    public static AlertSeverity? Rising(
        double value,
        AlertSeverity? current,
        double? advice,
        double? warning,
        double? critical,
        Func<double, double> clearsBelow)
    {
        ArgumentNullException.ThrowIfNull(clearsBelow);

        return Worst(
            advice,
            warning,
            critical,
            (level, threshold) => value >= threshold || (current >= level && value >= clearsBelow(threshold)));
    }

    /// <summary>For measurements where lower is worse, with a warning and a critical threshold.</summary>
    /// <param name="value">The measurement.</param>
    /// <param name="current">The level held now, or <see langword="null"/> when no alert is open.</param>
    /// <param name="warning">The value up to which a warning is raised.</param>
    /// <param name="critical">The value up to which a critical alert is raised.</param>
    /// <param name="clearsAbove">The value above which a held level with the given threshold ends.</param>
    /// <returns>The level, or <see langword="null"/> when no alert should be open.</returns>
    public static AlertSeverity? Falling(
        double value,
        AlertSeverity? current,
        double warning,
        double critical,
        Func<double, double> clearsAbove) =>
        Falling(value, current, null, warning, critical, clearsAbove);

    /// <summary>For measurements where lower is worse, such as days until a disk is full.</summary>
    /// <param name="value">The measurement.</param>
    /// <param name="current">The level held now, or <see langword="null"/> when no alert is open.</param>
    /// <param name="advice">
    /// The value up to which advice is raised; <see langword="null"/> when the rule has none.
    /// </param>
    /// <param name="warning">The value up to which a warning is raised; <see langword="null"/> for none.</param>
    /// <param name="critical">
    /// The value up to which a critical alert is raised; <see langword="null"/> for none.
    /// </param>
    /// <param name="clearsAbove">The value above which a held level with the given threshold ends.</param>
    /// <returns>The level, or <see langword="null"/> when no alert should be open.</returns>
    public static AlertSeverity? Falling(
        double value,
        AlertSeverity? current,
        double? advice,
        double? warning,
        double? critical,
        Func<double, double> clearsAbove)
    {
        ArgumentNullException.ThrowIfNull(clearsAbove);

        return Worst(
            advice,
            warning,
            critical,
            (level, threshold) => value <= threshold || (current >= level && value <= clearsAbove(threshold)));
    }

    /// <summary>
    /// For rules that clear only after a quiet while, such as no deadlock for 30 minutes: a held level stays while the
    /// condition still shows, and a higher one replaces it.
    /// </summary>
    /// <param name="raised">The level the measurement raises by itself, or <see langword="null"/>.</param>
    /// <param name="current">The level held now, or <see langword="null"/> when no alert is open.</param>
    /// <param name="stillShows">Whether the condition still shows within the rule's quiet while.</param>
    /// <returns>The level, or <see langword="null"/> when no alert should be open.</returns>
    public static AlertSeverity? HeldWhile(AlertSeverity? raised, AlertSeverity? current, bool stillShows) =>
        current is { } held && stillShows && (raised is null || raised < held) ? held : raised;

    private static AlertSeverity? Worst(
        double? advice,
        double? warning,
        double? critical,
        Func<AlertSeverity, double, bool> holds)
    {
        foreach (var level in _worstFirst)
        {
            var threshold = level switch
            {
                AlertSeverity.Critical => critical,
                AlertSeverity.Warning => warning,
                _ => advice,
            };

            if (threshold is { } reached && holds(level, reached))
            {
                return level;
            }
        }

        return null;
    }
}
