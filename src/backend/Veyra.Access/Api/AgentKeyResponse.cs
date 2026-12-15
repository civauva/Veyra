using Veyra.Access.Agents;

namespace Veyra.Access.Api;

/// <summary>An agent key without its secret (ADR 0084).</summary>
/// <param name="Id">The key's ID.</param>
/// <param name="Name">What it is called.</param>
/// <param name="TeamId">The team whose access it reads with.</param>
/// <param name="ShowSqlText">Whether the agent sees SQL statement text.</param>
/// <param name="ShowLogBodies">Whether the agent sees log message bodies.</param>
/// <param name="ShowRequestDetails">Whether the agent sees request details.</param>
/// <param name="ShowSourceCode">Whether the agent may read source code around a stack frame.</param>
/// <param name="AllowedNetworks">Addresses or networks it may come from; empty for any.</param>
/// <param name="ExpiresAt">When it stops.</param>
/// <param name="DisplayPrefix">The start of the key, safe to show.</param>
/// <param name="CreatedAt">When it was made.</param>
/// <param name="LastUsedAt">When it was last used; null when never.</param>
/// <param name="RevokedAt">When it was revoked; null while it holds.</param>
/// <param name="State"><c>active</c>, <c>expired</c>, or <c>revoked</c>.</param>
public sealed record AgentKeyResponse(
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
    DateTimeOffset? LastUsedAt,
    DateTimeOffset? RevokedAt,
    string State)
{
    internal static AgentKeyResponse Of(AgentKey key, DateTimeOffset now) => new(
        key.Id,
        key.Name,
        key.TeamId,
        key.ShowSqlText,
        key.ShowLogBodies,
        key.ShowRequestDetails,
        key.ShowSourceCode,
        key.AllowedNetworks,
        key.ExpiresAt,
        key.DisplayPrefix,
        key.CreatedAt,
        key.LastUsedAt,
        key.RevokedAt,
        key.RevokedAt is not null ? "revoked" : now >= key.ExpiresAt ? "expired" : "active");
}
