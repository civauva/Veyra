using System.Collections.Concurrent;
using Microsoft.Extensions.Options;
using Veyra.Core.Security;
using Veyra.Core.Topology;

namespace Veyra.Access.Keys;

/// <summary>
/// Checks ingestion keys for the Ingestion module, with a short in-memory cache so that most OTLP requests do not
/// touch the database.
/// </summary>
/// <remarks>
/// <para>
/// Only valid keys are cached. Caching rejected keys would let anyone who sends random keys fill the memory.
/// </para>
/// <para>
/// A cached key is re-checked against the database after <see cref="AccessOptions.KeyCacheDuration"/>, which bounds
/// how long a revoked key keeps working. Expiry is checked on every call, so an expired key stops at once.
/// </para>
/// </remarks>
/// <param name="store">Where keys are stored.</param>
/// <param name="clock">The clock for expiry and cache times.</param>
/// <param name="options">The Access settings, for the cache duration.</param>
/// <param name="agents">
/// The Agents module's keys, to mark an agent's key (<see cref="IngestionKeyCheck.FromAgent"/>). Read once per cache
/// period with the key itself, so a request never waits for it. Without the Agents module no key is an agent's.
/// </param>
internal sealed class IngestionKeyValidator(
    IngestionKeyStore store,
    TimeProvider clock,
    IOptionsMonitor<AccessOptions> options,
    IAgentReads? agents = null) : IIngestionKeyValidator
{
    private readonly ConcurrentDictionary<string, CachedKey> _cache = new(StringComparer.Ordinal);

    /// <inheritdoc/>
    public async ValueTask<IngestionKeyCheck> ValidateAsync(string presentedKey, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(presentedKey);

        if (!IngestionKeyFormat.LooksLikeKey(presentedKey))
        {
            return IngestionKeyCheck.Invalid;
        }

        var hash = IngestionKeyFormat.Hash(presentedKey);
        var cacheKey = Convert.ToHexString(hash);
        var now = clock.GetUtcNow();

        if (_cache.TryGetValue(cacheKey, out var cached) && now < cached.RecheckAt)
        {
            return cached.Key.IsActiveAt(now) ? ToCheck(cached.Key, cached.FromAgent) : IngestionKeyCheck.Invalid;
        }

        var key = await store.FindByHashAsync(hash, cancellationToken);

        if (key is null || !key.IsActiveAt(now))
        {
            _cache.TryRemove(cacheKey, out _);

            return IngestionKeyCheck.Invalid;
        }

        // Recording use once per cache period keeps the last-used time useful without a write per request.
        await store.TouchAsync(key.Id, now, cancellationToken);

        var fromAgent = agents is not null && (await agents.KeysAsync(cancellationToken)).ContainsKey(key.Id);

        _cache[cacheKey] = new CachedKey(key, fromAgent, now + options.CurrentValue.KeyCacheDuration);

        return ToCheck(key, fromAgent);
    }

    private static IngestionKeyCheck ToCheck(IngestionKey key, bool fromAgent) =>
        new(true, key.Id, key.Environments) { MinimumLevel = key.MinimumLevel, FromAgent = fromAgent };

    private sealed record CachedKey(IngestionKey Key, bool FromAgent, DateTimeOffset RecheckAt);
}
