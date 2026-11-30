namespace Veyra.Query.Streams.Api;

/// <summary>The data of a <c>rate</c> event: what was written per second over the last ten seconds.</summary>
/// <remarks>
/// The rates are counted per environment only, so a person whose teams see only some blocks gets none (ADR 0047).
/// </remarks>
/// <param name="Logs">Log records per second; <see langword="null"/> for a person who sees only some blocks.</param>
/// <param name="Spans">Spans per second; <see langword="null"/> for a person who sees only some blocks.</param>
/// <param name="Points">
/// Metric points per second; <see langword="null"/> for a person who sees only some blocks.
/// </param>
public sealed record LiveRateResponse(double? Logs, double? Spans, double? Points);
