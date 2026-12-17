namespace Veyra.Access.Keys;

/// <summary>
/// What an Admin sets for a browser app (ADR 0038). <see cref="BrowserAppRules.Normalize"/> checks it before it is
/// stored.
/// </summary>
/// <param name="Name">What people call the app.</param>
/// <param name="Service">The service Veyra writes the app's telemetry as.</param>
/// <param name="Environment">The environment Veyra writes the app's telemetry as.</param>
/// <param name="Origins">The sites its requests may come from, such as <c>https://app.example.com</c>.</param>
/// <param name="VisitorRecordsPerMinute">Records a minute that one client address may send.</param>
/// <param name="AppRecordsPerMinute">Records a minute that the whole app may send.</param>
/// <param name="TraceRatePercent">The share of clicks it traces, or null for Veyra to adjust it (ADR 0086).</param>
/// <param name="AllowLocalDevelopment">
/// Whether it also takes telemetry from any port of <c>localhost</c>, <c>127.0.0.1</c>, and <c>[::1]</c> (ADR 0087).
/// </param>
internal sealed record BrowserAppInput(
    string Name,
    string Service,
    string Environment,
    IReadOnlyList<string> Origins,
    int VisitorRecordsPerMinute,
    int AppRecordsPerMinute,
    double? TraceRatePercent = null,
    bool AllowLocalDevelopment = false);
