namespace Veyra.Access.Keys;

/// <summary>
/// A web app that sends from the browser (ADR 0038), as Veyra stores it: everything except its send key.
/// </summary>
/// <param name="Id">The app's ID.</param>
/// <param name="Name">What people call the app, for example <c>VPower 2</c>.</param>
/// <param name="Service">The service Veyra writes the app's telemetry as.</param>
/// <param name="Environment">The environment Veyra writes the app's telemetry as.</param>
/// <param name="Origins">The sites its requests may come from, as lower-case origins.</param>
/// <param name="VisitorRecordsPerMinute">Records a minute that one client address may send.</param>
/// <param name="AppRecordsPerMinute">Records a minute that the whole app may send.</param>
/// <param name="DisplayPrefix">The start of the send key, safe to show, for example <c>vbk_AbCdEfGh</c>.</param>
/// <param name="CreatedAt">When the app was added.</param>
/// <param name="KeyReplacedAt">When its key was last replaced, or <see langword="null"/> if never.</param>
/// <param name="LastUsedAt">When a browser last sent with the key, or <see langword="null"/> if never.</param>
/// <param name="TraceRatePercent">
/// The share of clicks it traces, fixed by an Admin; <see langword="null"/> when Veyra adjusts it per action (ADR 0086).
/// </param>
/// <param name="AllowLocalDevelopment">
/// Whether it also takes telemetry from any port of <c>localhost</c>, <c>127.0.0.1</c>, and <c>[::1]</c> (ADR 0087).
/// </param>
internal sealed record BrowserApp(
    Guid Id,
    string Name,
    string Service,
    string Environment,
    IReadOnlyList<string> Origins,
    int VisitorRecordsPerMinute,
    int AppRecordsPerMinute,
    string DisplayPrefix,
    DateTimeOffset CreatedAt,
    DateTimeOffset? KeyReplacedAt,
    DateTimeOffset? LastUsedAt,
    double? TraceRatePercent = null,
    bool AllowLocalDevelopment = false);
