namespace Veyra.Core.Topology;

/// <summary>
/// The calls of one service to one target over a window, added up from the per-minute counts the span writer keeps
/// (VEY-125, ADR 0043). Figures of the traces Veyra received, not of every request.
/// </summary>
/// <param name="Environment">The caller's environment, or <see langword="null"/>.</param>
/// <param name="Service">The calling service; for <see cref="CallTargetKind.Inbound"/>, the service called.</param>
/// <param name="Kind">What the target is.</param>
/// <param name="Target">
/// The target: a service name, <c>system server</c> for a database (<c>postgresql pg-01</c>), a destination, or a host;
/// empty for <see cref="CallTargetKind.Inbound"/>.
/// </param>
/// <param name="Calls">How many calls.</param>
/// <param name="Errors">How many of them failed.</param>
/// <param name="P95Milliseconds">
/// The 95th percentile of one call, from the latency buckets, or <see langword="null"/> without calls.
/// </param>
public sealed record CallCount(
    string? Environment,
    string Service,
    CallTargetKind Kind,
    string Target,
    long Calls,
    long Errors,
    double? P95Milliseconds);
