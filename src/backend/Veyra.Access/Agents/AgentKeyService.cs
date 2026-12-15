using System.Net;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Access.Keys;
using Veyra.Access.Teams;
using Veyra.Core.Audit;
using Veyra.Core.Security;

namespace Veyra.Access.Agents;

/// <summary>
/// Agent keys (ADR 0084): created and revoked by Admins, each written to the audit trail, and checked when an AI agent
/// presents one.
/// </summary>
/// <param name="store">The keys.</param>
/// <param name="cache">Teams, as access is computed from them.</param>
/// <param name="audit">The audit trail.</param>
/// <param name="options">Whether AI access is on.</param>
/// <param name="clock">The time.</param>
/// <param name="logger">Where security events are logged.</param>
internal sealed partial class AgentKeyService(
    AgentKeyStore store,
    AccessCache cache,
    IAuditWriter audit,
    IOptionsMonitor<AccessOptions> options,
    TimeProvider clock,
    ILogger<AgentKeyService> logger)
{
    /// <summary>Every key, newest first.</summary>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The keys, without secrets.</returns>
    public Task<IReadOnlyList<AgentKey>> ListAsync(CancellationToken cancellationToken) =>
        store.ListAsync(cancellationToken);

    /// <summary>Creates a key; its secret is returned this once and never again.</summary>
    /// <param name="input">What the Admin asked for.</param>
    /// <param name="actorId">The Admin.</param>
    /// <param name="actor">The Admin's email, for the audit trail.</param>
    /// <param name="cancellationToken">Stops the work.</param>
    /// <returns>The key and its secret.</returns>
    /// <exception cref="AccessValidationException">When the input breaks a rule or names no team.</exception>
    public async Task<(AgentKey Key, string Secret)> CreateAsync(
        AgentKeyInput input,
        Guid actorId,
        string actor,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        if (AgentKeyRules.Problem(input) is { } problem)
        {
            throw new AccessValidationException(problem);
        }

        var team = await cache.TeamAsync(input.TeamId, cancellationToken)
            ?? throw new AccessValidationException("That team does not exist.");
        var secret = IngestionKeyFormat.Generate(AgentCalls.KeyPrefix);
        var now = clock.GetUtcNow();
        var key = new AgentKey(
            Guid.CreateVersion7(),
            input.Name.Trim(),
            team.Id,
            input.ShowSqlText,
            input.ShowLogBodies,
            input.ShowRequestDetails,
            input.ShowSourceCode,
            input.AllowedNetworks.Select(network => network.Trim()).ToList(),
            now.AddDays(input.ExpiresInDays),
            IngestionKeyFormat.DisplayPrefix(secret),
            now,
            actorId,
            null,
            null);

        await store.InsertAsync(key, IngestionKeyFormat.Hash(secret), cancellationToken);
        await audit.WriteAsync(
            [
                Record(
                    VeyraAudit.AgentKeyCreated,
                    actor,
                    key,
                    $"{actor} made the agent key {key.Name} ({key.DisplayPrefix}) for the team {team.Name}, until "
                    + $"{key.ExpiresAt:yyyy-MM-dd}. It may see: {Kinds(key)}."),
            ],
            cancellationToken);
        LogCreated(key.Id, key.DisplayPrefix, team.Name, actorId);

        return (key, secret);
    }

    /// <summary>Revokes a key at once.</summary>
    /// <param name="id">The key.</param>
    /// <param name="actorId">The Admin.</param>
    /// <param name="actor">The Admin's email, for the audit trail.</param>
    /// <param name="cancellationToken">Stops the work.</param>
    /// <returns>True when a key that held was revoked.</returns>
    public async Task<bool> RevokeAsync(Guid id, Guid actorId, string actor, CancellationToken cancellationToken)
    {
        var key = await store.RevokeAsync(id, clock.GetUtcNow(), cancellationToken);

        if (key is null)
        {
            return false;
        }

        await audit.WriteAsync(
            [Record(VeyraAudit.AgentKeyRevoked, actor, key, $"{actor} revoked the agent key {key.Name} ({key.DisplayPrefix}).")],
            cancellationToken);
        LogRevoked(key.Id, key.DisplayPrefix, actorId);

        return true;
    }

    /// <summary>
    /// Checks a presented key: AI access on, a key with this secret, not revoked or past its end, from an allowed
    /// address, and its team still there.
    /// </summary>
    /// <param name="presented">The secret the agent sent.</param>
    /// <param name="remote">The agent's address.</param>
    /// <param name="checkNetworks">Whether to check the address against the key's networks.</param>
    /// <param name="cancellationToken">Stops the check.</param>
    /// <returns>The key and its access, or the reason it is refused.</returns>
    public async Task<AgentKeyCheck> CheckAsync(
        string presented,
        IPAddress? remote,
        bool checkNetworks,
        CancellationToken cancellationToken)
    {
        if (!options.CurrentValue.AiAccessEnabled)
        {
            return AgentKeyCheck.Refused("AI access is off. An Admin turns it on in Settings → AI access.");
        }

        if (!IngestionKeyFormat.LooksLikeKey(presented, AgentCalls.KeyPrefix))
        {
            return AgentKeyCheck.Refused("That is not an agent key.");
        }

        var key = await store.FindByHashAsync(IngestionKeyFormat.Hash(presented), cancellationToken);
        var now = clock.GetUtcNow();

        if (key is null || !key.HoldsAt(now))
        {
            return AgentKeyCheck.Refused("The agent key is unknown, revoked, or past its end.");
        }

        if (checkNetworks && !AgentKeyRules.Allows(key.AllowedNetworks, remote))
        {
            return AgentKeyCheck.Refused("The agent key may not be used from this address.");
        }

        var team = await cache.TeamAsync(key.TeamId, cancellationToken);

        if (team is null)
        {
            return AgentKeyCheck.Refused("The agent key's team no longer exists.");
        }

        await store.TouchAsync(key.Id, now, cancellationToken);

        return new AgentKeyCheck(key, AgentAccess.For(team, key), null);
    }

    private static string Kinds(AgentKey key)
    {
        var kinds = new List<string>();

        if (key.ShowSqlText)
        {
            kinds.Add("SQL text");
        }

        if (key.ShowLogBodies)
        {
            kinds.Add("log message bodies");
        }

        if (key.ShowRequestDetails)
        {
            kinds.Add("request details");
        }

        if (key.ShowSourceCode)
        {
            kinds.Add("source code");
        }

        return kinds.Count == 0 ? "no sensitive data" : string.Join(", ", kinds);
    }

    private AuditRecord Record(string action, string actor, AgentKey key, string text) =>
        new(
            clock.GetUtcNow(),
            VeyraAudit.Service,
            null,
            action,
            actor,
            $"agent key {key.Name}",
            "success",
            text,
            null,
            null,
            new Dictionary<string, string> { ["enduser.id"] = actor, ["veyra.agent_key.id"] = key.Id.ToString() },
            new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service });

    [LoggerMessage(
        EventId = 9401,
        Level = LogLevel.Warning,
        Message = "Security: agent key {KeyId} ({DisplayPrefix}) for team {Team} created by user {UserId}")]
    private partial void LogCreated(Guid keyId, string displayPrefix, string team, Guid userId);

    [LoggerMessage(
        EventId = 9402,
        Level = LogLevel.Warning,
        Message = "Security: agent key {KeyId} ({DisplayPrefix}) revoked by user {UserId}")]
    private partial void LogRevoked(Guid keyId, string displayPrefix, Guid userId);
}
