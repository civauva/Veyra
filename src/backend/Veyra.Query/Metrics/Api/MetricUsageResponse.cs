namespace Veyra.Query.Metrics.Api;

/// <summary>How much metric data Veyra holds.</summary>
/// <remarks>
/// The stored series, points, and bytes are counted across the whole installation, so they are left out for a person
/// whose teams see only some environments or blocks (ADR 0047).
/// </remarks>
/// <param name="Series">Stored series; <see langword="null"/> for a person who does not see everything.</param>
/// <param name="MaxSeries">The series limit.</param>
/// <param name="PointsPerSecond">
/// Points received per second over the last five minutes; <see langword="null"/> for a person who does not see
/// everything.
/// </param>
/// <param name="UsedBytes">
/// Disk space of series and points; <see langword="null"/> for a person who does not see everything.
/// </param>
/// <param name="RetentionDays">How many days of points are kept.</param>
/// <param name="Names">How many metric names were seen within the window.</param>
public sealed record MetricUsageResponse(
    int? Series,
    int MaxSeries,
    double? PointsPerSecond,
    long? UsedBytes,
    int RetentionDays,
    int Names);
