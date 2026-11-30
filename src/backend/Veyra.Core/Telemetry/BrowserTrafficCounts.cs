namespace Veyra.Core.Telemetry;

/// <summary>
/// A browser app's records over a time, counted by what happened to them (ADR 0038).
/// </summary>
/// <param name="Taken">Records queued for storage.</param>
/// <param name="RefusedByOrigin">Records refused because their request came from a site the app does not allow.</param>
/// <param name="RefusedByLimit">Records refused because the visitor or the app was over its limit.</param>
public sealed record BrowserTrafficCounts(long Taken, long RefusedByOrigin, long RefusedByLimit)
{
    /// <summary>No records at all.</summary>
    public static BrowserTrafficCounts None { get; } = new(0, 0, 0);
}
