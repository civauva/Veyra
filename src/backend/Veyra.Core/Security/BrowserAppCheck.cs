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
/// <param name="AllowLocalDevelopment">
/// Whether its requests may also come from any port of <c>localhost</c>, <c>127.0.0.1</c>, and <c>[::1]</c> (ADR 0087).
/// </param>
public sealed record BrowserAppCheck(
    Guid AppId,
    string Service,
    string Environment,
    IReadOnlyList<string> Origins,
    int VisitorRecordsPerMinute,
    int AppRecordsPerMinute,
    double? TraceRatePercent = null,
    bool AllowLocalDevelopment = false)
{
    /// <summary>What the list of every app's sites holds for an app that allows local development.</summary>
    public const string LocalDevelopment = "local-development";

    /// <summary>Whether the app's requests may come from the origin, ignoring case.</summary>
    /// <param name="origin">The request's <c>Origin</c> header.</param>
    /// <returns><see langword="true"/> when the app lists the origin.</returns>
    public bool Allows(string? origin) =>
        origin is not null
        && (Origins.Contains(origin.TrimEnd('/'), StringComparer.OrdinalIgnoreCase)
            || (AllowLocalDevelopment && IsLocal(origin)));

    /// <summary>
    /// Whether the origin is this machine's: <c>localhost</c>, <c>127.0.0.1</c>, or <c>[::1]</c> on any port, over
    /// <c>http</c> or <c>https</c>, with no path.
    /// </summary>
    /// <param name="origin">The request's <c>Origin</c> header.</param>
    /// <returns><see langword="true"/> for a local development origin.</returns>
    public static bool IsLocal(string? origin) =>
        Uri.TryCreate(origin?.TrimEnd('/'), UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
        && uri.AbsolutePath == "/"
        && uri.Host.ToLowerInvariant() is "localhost" or "127.0.0.1" or "[::1]";
}
