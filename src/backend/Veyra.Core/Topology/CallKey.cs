namespace Veyra.Core.Topology;

/// <summary>
/// The calls of one caller to one target in one environment, as they are counted per minute (ADR 0043): a line on the
/// map stands for one or more of them (ADR 0069).
/// </summary>
/// <param name="Environment">The environment, or <see langword="null"/> when the spans named none.</param>
/// <param name="Service">The calling service.</param>
/// <param name="Kind">What it calls.</param>
/// <param name="Target">The target, as counted.</param>
public sealed record CallKey(string? Environment, string Service, CallTargetKind Kind, string Target);
