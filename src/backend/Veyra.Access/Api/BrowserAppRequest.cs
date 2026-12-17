namespace Veyra.Access.Api;

/// <summary>Adds or changes a browser app (ADR 0038).</summary>
/// <param name="Name">What people call the app, for example <c>VPower 2</c>.</param>
/// <param name="Service">The service Veyra writes the app's telemetry as, for example <c>vpower-web</c>.</param>
/// <param name="Environment">The environment Veyra writes it as, for example <c>production</c>.</param>
/// <param name="Origins">The sites its requests come from, such as <c>https://app.example.com</c>: one to twenty.</param>
/// <param name="VisitorRecordsPerMinute">Records a minute one client address may send; leave out for 600.</param>
/// <param name="AppRecordsPerMinute">Records a minute the whole app may send; leave out for 20,000.</param>
/// <param name="TraceRatePercent">
/// The share of clicks it traces, 0 to 100; leave out for Veyra to adjust it per action (ADR 0086).
/// </param>
/// <param name="AllowLocalDevelopment">
/// Whether it also takes telemetry from any port of <c>localhost</c>, <c>127.0.0.1</c>, and <c>[::1]</c> (ADR 0087).
/// </param>
public sealed record BrowserAppRequest(
    string Name,
    string Service,
    string Environment,
    IReadOnlyList<string> Origins,
    int? VisitorRecordsPerMinute,
    int? AppRecordsPerMinute,
    double? TraceRatePercent = null,
    bool AllowLocalDevelopment = false);
