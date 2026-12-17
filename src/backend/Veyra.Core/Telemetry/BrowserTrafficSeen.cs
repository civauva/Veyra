namespace Veyra.Core.Telemetry;

/// <summary>
/// When a browser app's records were last taken and last refused by site, and from which site (ADR 0087). The Add
/// wizard waits on it, and names the site of a refused page so the fix is one click.
/// </summary>
/// <param name="TakenAt">When records were last queued for storage, or <see langword="null"/> if never.</param>
/// <param name="TakenOrigin">The site they came from.</param>
/// <param name="RefusedAt">When records were last refused because of their site, or <see langword="null"/> if never.</param>
/// <param name="RefusedOrigin">The site they came from, as the browser said it.</param>
public sealed record BrowserTrafficSeen(
    DateTimeOffset? TakenAt,
    string? TakenOrigin,
    DateTimeOffset? RefusedAt,
    string? RefusedOrigin)
{
    /// <summary>Nothing seen since Veyra started.</summary>
    public static BrowserTrafficSeen Never { get; } = new(null, null, null, null);
}
