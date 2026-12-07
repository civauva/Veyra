namespace Veyra.Query.Home;

/// <summary>How many of the open alerts the home tells are at each severity (VEY-68).</summary>
/// <param name="Criticals">The critical alerts.</param>
/// <param name="Warnings">The warnings.</param>
public sealed record AlertCountsResponse(int Criticals, int Warnings);
