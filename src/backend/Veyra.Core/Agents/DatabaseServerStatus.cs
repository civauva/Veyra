using Veyra.Core.Telemetry;

namespace Veyra.Core.Agents;

/// <summary>
/// A database server a Veyra agent reads, as set up on Settings, with how far the agent gets with it (VEY-249).
/// </summary>
/// <param name="Block">The server's block, such as <c>microsoft.sql_server sql-prod-01</c>.</param>
/// <param name="AgentName">The name of the agent that reads it.</param>
/// <param name="AgentHost">The machine the agent runs on; <see langword="null"/> until it says.</param>
/// <param name="AgentLastSeenAt">When the agent last connected; <see langword="null"/> for never.</param>
/// <param name="Reach">How far the agent gets with it.</param>
/// <param name="Detail">The error behind <paramref name="Reach"/>, as the agent logged it; otherwise none.</param>
/// <param name="AddedAt">
/// When it was added or last changed: an agent needs a few minutes to read a server it was just given.
/// </param>
/// <param name="Environment">The environment it was set up in.</param>
public sealed record DatabaseServerStatus(
    TelemetryBlock Block,
    string AgentName,
    string? AgentHost,
    DateTimeOffset? AgentLastSeenAt,
    DatabaseServerReach Reach,
    string? Detail,
    DateTimeOffset AddedAt,
    string Environment);
