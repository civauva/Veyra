namespace Veyra.Core.Agents;

/// <summary>How one of Veyra's agents stands, as the Agents page tells it (ADR 0019).</summary>
/// <param name="Name">The agent's name, such as "Built in".</param>
/// <param name="State">
/// Its state, named as on the Agents page: <c>NotConnected</c>, <c>Offline</c>, <c>ConfigurationFailed</c>,
/// <c>Unhealthy</c>, or <c>Online</c>.
/// </param>
/// <param name="LastSeenAt">When it last polled; <see langword="null"/> for never.</param>
/// <param name="Version">The Collector's version, once the agent has said.</param>
/// <param name="HostName">The machine or container it runs on, once it has said.</param>
/// <param name="ExpectedVersion">The version this Veyra installs and tests (VEY-127).</param>
/// <param name="ReleasesBehind">
/// How many releases its version is behind the expected one: more than zero when it was installed with an older Veyra,
/// below zero when newer, and <see langword="null"/> while it has not said a version (VEY-127).
/// </param>
public sealed record AgentStatus(
    string Name,
    string State,
    DateTimeOffset? LastSeenAt,
    string? Version,
    string? HostName = null,
    string? ExpectedVersion = null,
    int? ReleasesBehind = null);
