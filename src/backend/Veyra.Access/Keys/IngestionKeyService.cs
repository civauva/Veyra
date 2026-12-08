using Microsoft.Extensions.Logging;
using Veyra.Core.Telemetry;

namespace Veyra.Access.Keys;

/// <summary>
/// Creates, lists, and revokes ingestion keys. Only administrators reach it, through the ingestion keys endpoints.
/// </summary>
/// <param name="store">Where keys are stored.</param>
/// <param name="clock">The clock for creation and revocation times.</param>
/// <param name="logger">Receives the security events of ADR 0008.</param>
internal sealed partial class IngestionKeyService(
    IngestionKeyStore store,
    TimeProvider clock,
    ILogger<IngestionKeyService> logger)
{
    /// <summary>
    /// Creates a key and returns its secret, which is never available again.
    /// </summary>
    /// <param name="name">What the key is for.</param>
    /// <param name="environments">
    /// The environments the key may send data for, or <see langword="null"/> for all.
    /// </param>
    /// <param name="expiresAt">When the key stops working by itself, or <see langword="null"/> for never.</param>
    /// <param name="createdBy">
    /// The administrator who creates the key, or <see langword="null"/> when Veyra issues it for itself.
    /// </param>
    /// <param name="cancellationToken">Cancels the creation.</param>
    /// <returns>The stored key and its secret.</returns>
    public async Task<CreatedIngestionKey> CreateAsync(
        string name,
        IReadOnlyList<string>? environments,
        DateTimeOffset? expiresAt,
        Guid? createdBy,
        CancellationToken cancellationToken)
    {
        var secret = IngestionKeyFormat.Generate();
        var key = new IngestionKey(
            Id: Guid.CreateVersion7(),
            Name: name.Trim(),
            DisplayPrefix: IngestionKeyFormat.DisplayPrefix(secret),
            Environments: environments is { Count: > 0 } ? environments : null,
            CreatedBy: createdBy,
            CreatedAt: clock.GetUtcNow(),
            ExpiresAt: expiresAt,
            RevokedAt: null,
            LastUsedAt: null);

        await store.InsertAsync(key, IngestionKeyFormat.Hash(secret), cancellationToken);

        if (createdBy is { } user)
        {
            LogKeyCreated(key.Id, key.Name, key.DisplayPrefix, user);
        }
        else
        {
            LogKeyIssued(key.Id, key.Name, key.DisplayPrefix);
        }

        return new CreatedIngestionKey(key, secret);
    }

    /// <summary>Lists all keys, newest first, without their secrets.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The keys.</returns>
    public Task<IReadOnlyList<IngestionKey>> ListAsync(CancellationToken cancellationToken) =>
        store.ListAsync(cancellationToken);

    /// <summary>
    /// Revokes a key. Senders using it are rejected once the validator's cache has expired.
    /// </summary>
    /// <param name="id">The key's ID.</param>
    /// <param name="revokedBy">
    /// The administrator who revokes the key, or <see langword="null"/> when Veyra revokes a key it issued.
    /// </param>
    /// <param name="cancellationToken">Cancels the revocation.</param>
    /// <returns><see langword="true"/> when an active key was revoked; <see langword="false"/> otherwise.</returns>
    public async Task<bool> RevokeAsync(Guid id, Guid? revokedBy, CancellationToken cancellationToken)
    {
        var revoked = await store.RevokeAsync(id, clock.GetUtcNow(), cancellationToken);

        if (revoked && revokedBy is { } user)
        {
            LogKeyRevoked(id, user);
        }
        else if (revoked)
        {
            LogKeyRevokedByVeyra(id);
        }

        return revoked;
    }

    /// <summary>
    /// Deletes a key for good, so it leaves the list. Only a key that no longer works can go: a working key is revoked
    /// first, so its senders are cut off by a revocation that is logged on its own.
    /// </summary>
    /// <param name="id">The key's ID.</param>
    /// <param name="deletedBy">The administrator who deletes the key.</param>
    /// <param name="cancellationToken">Cancels the deletion.</param>
    /// <returns>Whether the key was deleted, unknown, or kept because it still works.</returns>
    public async Task<IngestionKeyDeletion> DeleteAsync(Guid id, Guid deletedBy, CancellationToken cancellationToken)
    {
        if (await store.DeleteInactiveAsync(id, clock.GetUtcNow(), cancellationToken))
        {
            LogKeyDeleted(id, deletedBy);

            return IngestionKeyDeletion.Deleted;
        }

        return await store.ExistsAsync(id, cancellationToken)
            ? IngestionKeyDeletion.StillActive
            : IngestionKeyDeletion.NotFound;
    }

    /// <summary>
    /// Sets the level below which a key's lines are dropped as they arrive, first of all (ADR 0060 section 7). Senders
    /// using the key get it once the validator's cache has expired, within a minute by default.
    /// </summary>
    /// <param name="id">The key's ID.</param>
    /// <param name="level">The minimum level; null keeps every level.</param>
    /// <param name="changedBy">The administrator who changed it.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>Whether a key that is not revoked was changed.</returns>
    public async Task<bool> SetMinimumLevelAsync(
        Guid id,
        LogSeverity? level,
        Guid changedBy,
        CancellationToken cancellationToken)
    {
        var changed = await store.SetMinimumLevelAsync(id, level, cancellationToken);

        if (changed)
        {
            LogMinimumLevelSet(id, level, changedBy);
        }

        return changed;
    }

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "Ingestion key {KeyId} keeps lines at {MinimumLevel} and above, set by user {UserId}")]
    private partial void LogMinimumLevelSet(Guid keyId, LogSeverity? minimumLevel, Guid userId);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: ingestion key {KeyId} {KeyName} ({DisplayPrefix}) created by user {UserId}")]
    private partial void LogKeyCreated(Guid keyId, string keyName, string displayPrefix, Guid userId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Security: ingestion key {KeyId} revoked by user {UserId}")]
    private partial void LogKeyRevoked(Guid keyId, Guid userId);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: ingestion key {KeyId} deleted permanently by user {UserId}")]
    private partial void LogKeyDeleted(Guid keyId, Guid userId);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: ingestion key {KeyId} {KeyName} ({DisplayPrefix}) issued by Veyra for itself")]
    private partial void LogKeyIssued(Guid keyId, string keyName, string displayPrefix);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Security: ingestion key {KeyId} revoked by Veyra")]
    private partial void LogKeyRevokedByVeyra(Guid keyId);
}
