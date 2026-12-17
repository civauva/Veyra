using Veyra.Core.Telemetry;

namespace Veyra.Access.Api;

/// <summary>A browser app, without its send key, and what it sent over the last hour (ADR 0038).</summary>
/// <param name="Id">The app's ID.</param>
/// <param name="Name">What people call the app.</param>
/// <param name="Service">The service Veyra writes its telemetry as.</param>
/// <param name="Environment">The environment Veyra writes its telemetry as.</param>
/// <param name="Origins">The sites its requests may come from.</param>
/// <param name="VisitorRecordsPerMinute">Records a minute one client address may send.</param>
/// <param name="AppRecordsPerMinute">Records a minute the whole app may send.</param>
/// <param name="DisplayPrefix">The start of its send key, for example <c>vbk_AbCdEfGh</c>.</param>
/// <param name="CreatedAt">When the app was added.</param>
/// <param name="KeyReplacedAt">When its key was last replaced.</param>
/// <param name="LastUsedAt">When a browser last sent with its key.</param>
/// <param name="LastHour">Its records taken and refused over the last hour, counted since Veyra started.</param>
/// <param name="TraceRatePercent">The share of clicks it traces, or null when Veyra adjusts it (ADR 0086).</param>
/// <param name="AllowLocalDevelopment">
/// Whether it also takes telemetry from any port of <c>localhost</c>, <c>127.0.0.1</c>, and <c>[::1]</c> (ADR 0087).
/// </param>
/// <param name="Seen">When and from which site its records were last taken and last refused (ADR 0087).</param>
public sealed record BrowserAppResponse(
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
    BrowserTrafficCounts LastHour,
    double? TraceRatePercent,
    bool AllowLocalDevelopment,
    BrowserTrafficSeen Seen);
