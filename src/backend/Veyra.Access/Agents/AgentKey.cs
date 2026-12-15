namespace Veyra.Access.Agents;

/// <summary>A key an AI agent reads Veyra with over MCP (ADR 0084), without its secret.</summary>
/// <param name="Id">The key's ID.</param>
/// <param name="Name">What the Admin called it, such as "Claude Code · ops".</param>
/// <param name="TeamId">The team whose areas, environments, and blocks the agent reads.</param>
/// <param name="ShowSqlText">Whether the agent sees SQL statement text.</param>
/// <param name="ShowLogBodies">Whether the agent sees log message bodies.</param>
/// <param name="ShowRequestDetails">Whether the agent sees request details, the attributes of logs and spans.</param>
/// <param name="ShowSourceCode">Whether the agent may read the code around a stack frame (ADR 0034).</param>
/// <param name="AllowedNetworks">The addresses or networks it may come from; empty for any.</param>
/// <param name="ExpiresAt">When it stops working.</param>
/// <param name="DisplayPrefix">The start of the key, safe to show, such as <c>vya_AbCdEfGh</c>.</param>
/// <param name="CreatedAt">When it was created.</param>
/// <param name="CreatedBy">The Admin who created it.</param>
/// <param name="LastUsedAt">When an agent last used it; null when never.</param>
/// <param name="RevokedAt">When an Admin revoked it; null while it holds.</param>
internal sealed record AgentKey(
    Guid Id,
    string Name,
    Guid TeamId,
    bool ShowSqlText,
    bool ShowLogBodies,
    bool ShowRequestDetails,
    bool ShowSourceCode,
    IReadOnlyList<string> AllowedNetworks,
    DateTimeOffset ExpiresAt,
    string DisplayPrefix,
    DateTimeOffset CreatedAt,
    Guid CreatedBy,
    DateTimeOffset? LastUsedAt,
    DateTimeOffset? RevokedAt)
{
    /// <summary>Whether the key works at a moment: not revoked and not past its end.</summary>
    /// <param name="now">The moment.</param>
    /// <returns>True while it holds.</returns>
    public bool HoldsAt(DateTimeOffset now) => RevokedAt is null && now < ExpiresAt;
}
