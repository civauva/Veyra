namespace Veyra.Alerting.Digest;

/// <summary>A slow service's slowest route over the week, for the digest's Speed part (VEY-123).</summary>
/// <param name="Method">The HTTP method, when the SDK sends it.</param>
/// <param name="Route">The route template, such as <c>/orders/{id}</c>.</param>
/// <param name="P95Milliseconds">The 95th percentile of its requests over the week, from the request durations.</param>
/// <param name="Requests">How many requests it answered in the week.</param>
internal sealed record DigestRoute(string? Method, string Route, double P95Milliseconds, long Requests);
