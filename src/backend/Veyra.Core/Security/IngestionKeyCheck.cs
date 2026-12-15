using Veyra.Core.Telemetry;

namespace Veyra.Core.Security;

/// <summary>
/// The result of checking an ingestion key.
/// </summary>
/// <param name="IsValid">Whether the key exists, is not revoked, and has not expired.</param>
/// <param name="KeyId">The key's ID when it is valid, for logging and for its last-used time.</param>
/// <param name="AllowedEnvironments">
/// The environments the key may send data for, matched against <c>deployment.environment.name</c>.
/// <see langword="null"/> means every environment.
/// </param>
public sealed record IngestionKeyCheck(bool IsValid, Guid? KeyId, IReadOnlyList<string>? AllowedEnvironments)
{
    /// <summary>The result for a missing, unknown, revoked, or expired key.</summary>
    public static IngestionKeyCheck Invalid { get; } = new(false, null, null);

    /// <summary>
    /// Whether the records come from the browser endpoint (ADR 0038), where <see cref="KeyId"/> is the browser app;
    /// the Data flow screen counts them as a browser app's (ADR 0045).
    /// </summary>
    public bool FromBrowser { get; init; }

    /// <summary>
    /// Whether the key belongs to one of Veyra's own agents (ADR 0019). Only an agent's key may answer a connection
    /// probe (ADR 0028): a probe's answer tells an Admin whether a server can be read, so no other sender may
    /// give one.
    /// </summary>
    public bool FromAgent { get; init; }

    /// <summary>
    /// The level below which the key's log lines are dropped as they arrive, before any drop rule (ADR 0060 section
    /// 7); <see langword="null"/> keeps every level.
    /// </summary>
    public LogSeverity? MinimumLevel { get; init; }
}
