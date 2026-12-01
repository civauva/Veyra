namespace Veyra.Uptime.Api;

/// <summary>A check's runs in one step of its response time chart.</summary>
/// <param name="At">The start of the step.</param>
/// <param name="Ms">The average response time of the runs that answered, in milliseconds; null for none.</param>
/// <param name="Runs">How many runs fell in the step.</param>
/// <param name="Failed">How many of them failed.</param>
public sealed record ResponseTimeResponse(DateTimeOffset At, double? Ms, int Runs, int Failed);
