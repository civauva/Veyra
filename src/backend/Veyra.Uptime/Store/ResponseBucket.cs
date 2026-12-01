namespace Veyra.Uptime.Store;

/// <summary>A check's runs in one step of a chart.</summary>
/// <param name="At">The start of the step.</param>
/// <param name="AverageMs">
/// The average response time of its runs that answered; <see langword="null"/> for none.
/// </param>
/// <param name="Runs">How many runs fell in the step.</param>
/// <param name="Failed">How many of them failed.</param>
internal sealed record ResponseBucket(DateTimeOffset At, double? AverageMs, int Runs, int Failed);
