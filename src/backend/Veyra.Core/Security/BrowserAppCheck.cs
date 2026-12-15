namespace Veyra.Core.Security;

/// <summary>
/// The browser app a valid send key belongs to (ADR 0038): what Veyra writes its telemetry as, where it may come from,
/// and how much it may send.
/// </summary>
/// <param name="AppId">The app's ID, for its counts and its last-used time.</param>
/// <param name="Service">The service Veyra sets on every resource, whatever the browser sent.</param>
/// <param name="Environment">The environment Veyra sets on every resource, whatever the browser sent.</param>
/// <param name="Origins">The sites the app's requests may come from, as lower-case origins.</param>
/// <param name="VisitorRecordsPerMinute">Records a minute that one client address may send for the app.</param>
/// <param name="AppRecordsPerMinute">Records a minute that the whole app may send.</param>
/// <param name="TraceRatePercent">
/// The share of clicks the app traces, fixed by an Admin; <see langword="null"/> when Veyra adjusts it (ADR 0086).
/// </param>
public sealed record BrowserAppCheck(
    Guid AppId,
    string Service,
    string Environment,
    IReadOnlyList<string> Origins,
    int VisitorRecordsPerMinute,
    int AppRecordsPerMinute,
    double? TraceRatePercent = null)
{
    /// <summary>Whether the app's requests may come from the origin, ignoring case.</summary>
    /// <param name="origin">The request's <c>Origin</c> header.</param>
    /// <returns><see langword="true"/> when the app lists the origin.</returns>
    public bool Allows(string? origin) =>
        origin is not null && Origins.Contains(origin.TrimEnd('/'), StringComparer.OrdinalIgnoreCase);
}
