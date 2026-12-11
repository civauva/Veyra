namespace Veyra.Alerting.Digest;

/// <summary>How fast one service answered over the week, for the digest's Speed part (VEY-123).</summary>
/// <param name="Service">The service.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
/// <param name="P95Milliseconds">The 95th percentile of its requests over the week, from the traced calls.</param>
/// <param name="PreviousP95Milliseconds">The same the week before; <see langword="null"/> without requests then.</param>
/// <param name="Requests">How many traced requests it answered in the week.</param>
internal sealed record DigestServiceSpeed(
    string Service,
    string? Environment,
    double P95Milliseconds,
    double? PreviousP95Milliseconds,
    long Requests)
{
    /// <summary>
    /// Its slowest route with enough requests, from the request durations its SDK sends; <see langword="null"/> when
    /// it sends none.
    /// </summary>
    public DigestRoute? SlowestRoute { get; init; }
}
