using System.Collections.Concurrent;
using Microsoft.Extensions.Options;
using Veyra.Core.Security;

namespace Veyra.Access.Keys;

/// <summary>
/// Checks browser apps' send keys and sites for the Ingestion module (ADR 0038), with a short in-memory cache so that
/// most browser requests do not touch the database.
/// </summary>
/// <remarks>
/// <para>
/// Only valid keys are cached: caching rejected ones would let anyone who sends random keys fill the memory. The sites
/// of all apps are cached as one set.
/// </para>
/// <para>
/// Every change on Settings calls <see cref="Forget"/>, so a replaced key, a removed app, or a changed site takes
/// effect at once. Without a change, a cached entry is read again after <see cref="AccessOptions.KeyCacheDuration"/>.
/// </para>
/// </remarks>
/// <param name="store">Where browser apps are stored.</param>
/// <param name="clock">The clock for cache times.</param>
/// <param name="options">The Access settings, for the cache duration.</param>
internal sealed class BrowserAppKeys(
    BrowserAppStore store,
    TimeProvider clock,
    IOptionsMonitor<AccessOptions> options) : IBrowserAppKeys
{
    private readonly ConcurrentDictionary<string, Cached<BrowserApp>> _keys = new(StringComparer.Ordinal);

    private Cached<HashSet<string>>? _origins;

    // Counts the changes, so a read that began before a change never caches what it found.
    private long _generation;

    /// <inheritdoc/>
    public async ValueTask<BrowserAppCheck?> ValidateAsync(string presentedKey, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(presentedKey);

        if (!IngestionKeyFormat.LooksLikeKey(presentedKey, IngestionKeyFormat.BrowserPrefix))
        {
            return null;
        }

        var hash = IngestionKeyFormat.Hash(presentedKey);
        var cacheKey = Convert.ToHexString(hash);
        var now = clock.GetUtcNow();

        if (_keys.TryGetValue(cacheKey, out var cached) && now < cached.RecheckAt)
        {
            return ToCheck(cached.Value);
        }

        var generation = Interlocked.Read(ref _generation);
        var app = await store.FindByHashAsync(hash, cancellationToken);

        if (app is null)
        {
            _keys.TryRemove(cacheKey, out _);

            return null;
        }

        // Recording use once per cache period keeps the last-used time useful without a write per request.
        await store.TouchAsync(app.Id, now, cancellationToken);

        if (generation == Interlocked.Read(ref _generation))
        {
            _keys[cacheKey] = new Cached<BrowserApp>(app, now + options.CurrentValue.KeyCacheDuration);
        }

        return ToCheck(app);
    }

    /// <inheritdoc/>
    public async ValueTask<bool> AllowsOriginAsync(string origin, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(origin);

        var now = clock.GetUtcNow();
        var cached = _origins;

        if (cached is null || now >= cached.RecheckAt)
        {
            var generation = Interlocked.Read(ref _generation);
            var listed = await store.ListOriginsAsync(cancellationToken);
            cached = new Cached<HashSet<string>>(
                new HashSet<string>(listed, StringComparer.OrdinalIgnoreCase),
                now + options.CurrentValue.KeyCacheDuration);

            if (generation == Interlocked.Read(ref _generation))
            {
                _origins = cached;
            }
        }

        // An app that allows local development lists the marker in place of every local origin (ADR 0087).
        return cached.Value.Contains(origin.TrimEnd('/'))
            || (BrowserAppCheck.IsLocal(origin) && cached.Value.Contains(BrowserAppCheck.LocalDevelopment));
    }

    /// <inheritdoc />
    public async ValueTask<BrowserAppCheck?> FindAsync(
        string service,
        string environment,
        CancellationToken cancellationToken)
    {
        var apps = await store.ListAsync(cancellationToken);
        var app = apps.FirstOrDefault(candidate =>
            candidate.Service == service && candidate.Environment == environment);

        return app is null ? null : ToCheck(app);
    }

    /// <summary>
    /// Drops everything cached, after an app was added, changed, given a new key, or removed.
    /// </summary>
    public void Forget()
    {
        Interlocked.Increment(ref _generation);
        _keys.Clear();
        _origins = null;
    }

    private static BrowserAppCheck ToCheck(BrowserApp app) => new(
        app.Id,
        app.Service,
        app.Environment,
        app.Origins,
        app.VisitorRecordsPerMinute,
        app.AppRecordsPerMinute,
        app.TraceRatePercent,
        app.AllowLocalDevelopment);

    private sealed record Cached<T>(T Value, DateTimeOffset RecheckAt);
}
