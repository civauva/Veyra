namespace Veyra.Core.Metrics.Health;

/// <summary>A service's slowest route over a period, among those with enough requests (VEY-123).</summary>
/// <param name="Method">The HTTP method, when the SDK sends it.</param>
/// <param name="Route">The route template, such as <c>/orders/{id}</c>.</param>
/// <param name="P95Seconds">The 95th percentile of its request durations over the period.</param>
/// <param name="Requests">How many requests it answered in the period.</param>
public sealed record SlowRoute(string? Method, string Route, double P95Seconds, long Requests);
