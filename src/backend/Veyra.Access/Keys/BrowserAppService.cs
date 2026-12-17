using Microsoft.Extensions.Logging;

namespace Veyra.Access.Keys;

/// <summary>
/// Adds, changes, re-keys, lists, and removes browser apps (ADR 0038). Only Admins reach it, through Settings →
/// Browser apps.
/// </summary>
/// <param name="store">Where browser apps are stored.</param>
/// <param name="keys">The key check, told about every change so it takes effect at once.</param>
/// <param name="clock">The clock for creation and replacement times.</param>
/// <param name="logger">Receives the security events of ADR 0008.</param>
internal sealed partial class BrowserAppService(
    BrowserAppStore store,
    BrowserAppKeys keys,
    TimeProvider clock,
    ILogger<BrowserAppService> logger)
{
    /// <summary>Adds an app and returns its send key, which is never available again.</summary>
    /// <param name="input">What the Admin entered.</param>
    /// <param name="createdBy">The Admin who adds the app.</param>
    /// <param name="cancellationToken">Cancels the creation.</param>
    /// <returns>The stored app and its key.</returns>
    /// <exception cref="AccessValidationException">The input cannot be saved.</exception>
    /// <exception cref="AccessConflictException">An app for the same service and environment exists.</exception>
    public async Task<CreatedBrowserApp> CreateAsync(
        BrowserAppInput input,
        Guid createdBy,
        CancellationToken cancellationToken)
    {
        var normalized = BrowserAppRules.Normalize(input);
        var secret = IngestionKeyFormat.Generate(IngestionKeyFormat.BrowserPrefix);
        var app = new BrowserApp(
            Id: Guid.CreateVersion7(),
            Name: normalized.Name,
            Service: normalized.Service,
            Environment: normalized.Environment,
            Origins: normalized.Origins,
            VisitorRecordsPerMinute: normalized.VisitorRecordsPerMinute,
            AppRecordsPerMinute: normalized.AppRecordsPerMinute,
            DisplayPrefix: IngestionKeyFormat.DisplayPrefix(secret),
            CreatedAt: clock.GetUtcNow(),
            KeyReplacedAt: null,
            LastUsedAt: null,
            TraceRatePercent: normalized.TraceRatePercent,
            AllowLocalDevelopment: normalized.AllowLocalDevelopment);

        if (!await store.InsertAsync(app, IngestionKeyFormat.Hash(secret), createdBy, cancellationToken))
        {
            throw new AccessConflictException(
                $"A browser app for {app.Service} in {app.Environment} exists already.");
        }

        keys.Forget();
        LogAppCreated(app.Id, app.Service, app.Environment, app.DisplayPrefix, createdBy);

        return new CreatedBrowserApp(app, secret);
    }

    /// <summary>Changes an app's name, service, environment, sites, or limits. Its key stays.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="input">What the Admin entered.</param>
    /// <param name="changedBy">The Admin who changes the app.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>The changed app; <see langword="null"/> when there is no such app.</returns>
    /// <exception cref="AccessValidationException">The input cannot be saved.</exception>
    /// <exception cref="AccessConflictException">Another app has the same service and environment.</exception>
    public async Task<BrowserApp?> UpdateAsync(
        Guid id,
        BrowserAppInput input,
        Guid changedBy,
        CancellationToken cancellationToken)
    {
        var updated = await store.UpdateAsync(id, BrowserAppRules.Normalize(input), cancellationToken);

        if (updated is not null)
        {
            keys.Forget();
            LogAppChanged(updated.Id, updated.Service, updated.Environment, changedBy);
        }

        return updated;
    }

    /// <summary>Gives an app a new send key. The old key stops at once.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="replacedBy">The Admin who replaces the key.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>The app and its new key; <see langword="null"/> when there is no such app.</returns>
    public async Task<CreatedBrowserApp?> ReplaceKeyAsync(
        Guid id,
        Guid replacedBy,
        CancellationToken cancellationToken)
    {
        var secret = IngestionKeyFormat.Generate(IngestionKeyFormat.BrowserPrefix);
        var app = await store.ReplaceKeyAsync(
            id,
            IngestionKeyFormat.DisplayPrefix(secret),
            IngestionKeyFormat.Hash(secret),
            clock.GetUtcNow(),
            cancellationToken);

        if (app is null)
        {
            return null;
        }

        keys.Forget();
        LogKeyReplaced(app.Id, app.DisplayPrefix, replacedBy);

        return new CreatedBrowserApp(app, secret);
    }

    /// <summary>Removes an app. Its key stops at once.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="removedBy">The Admin who removes the app.</param>
    /// <param name="cancellationToken">Cancels the removal.</param>
    /// <returns><see langword="true"/> when an app was removed.</returns>
    public async Task<bool> DeleteAsync(Guid id, Guid removedBy, CancellationToken cancellationToken)
    {
        var removed = await store.DeleteAsync(id, cancellationToken);

        if (removed is null)
        {
            return false;
        }

        keys.Forget();
        LogAppRemoved(removed.Id, removed.Service, removed.Environment, removedBy);

        return true;
    }

    /// <summary>Lists every app by service, then environment, without keys.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The apps.</returns>
    public Task<IReadOnlyList<BrowserApp>> ListAsync(CancellationToken cancellationToken) =>
        store.ListAsync(cancellationToken);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: browser app {AppId} for {Service} in {Environment} ({DisplayPrefix}) added by user {UserId}")]
    private partial void LogAppCreated(
        Guid appId,
        string service,
        string environment,
        string displayPrefix,
        Guid userId);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: browser app {AppId} for {Service} in {Environment} changed by user {UserId}")]
    private partial void LogAppChanged(Guid appId, string service, string environment, Guid userId);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: browser app {AppId} given a new key ({DisplayPrefix}) by user {UserId}")]
    private partial void LogKeyReplaced(Guid appId, string displayPrefix, Guid userId);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: browser app {AppId} for {Service} in {Environment} removed by user {UserId}")]
    private partial void LogAppRemoved(Guid appId, string service, string environment, Guid userId);
}
