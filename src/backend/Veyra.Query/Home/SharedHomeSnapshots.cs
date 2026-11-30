using Veyra.Core.Security;

namespace Veyra.Query.Home;

/// <summary>
/// Builds the home snapshot once per environment and scope every <see cref="Lifetime"/> and gives it to everyone who
/// asks (ADR 0015), so twenty open homes cost what one does. Requests that arrive while a snapshot is being built wait
/// for that build instead of starting their own.
/// </summary>
/// <remarks>
/// A snapshot holds no per-person data beyond what a person's teams let them see (ADR 0047): it is kept by the
/// environments seen, so people who see the same share it and nobody is given another's. Times are sent in UTC for the
/// browser to show in each person's zone. A failed build is not kept, so the next request tries again.
/// </remarks>
/// <param name="build">Builds the snapshot of one environment, or of all of them for null, within a scope.</param>
/// <param name="clock">The clock that decides when a snapshot is too old.</param>
internal sealed class SharedHomeSnapshots(
    Func<string?, ReadScope, CancellationToken, Task<HomeResponse>> build,
    TimeProvider clock)
{
    /// <summary>
    /// How long a snapshot is shared. The frontend asks every 15 seconds, so one browser never sees the same one twice.
    /// </summary>
    public static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(5);

    private readonly Lock _lock = new();

    // Keyed by the environment asked for and the scope's key, so a snapshot goes only to people who see the same.
    private readonly Dictionary<(string Environment, string Scope), Entry> _entries = [];

    /// <summary>
    /// Drops the shared snapshots, so the next request builds a new one, as after "Clear all telemetry".
    /// </summary>
    public void Forget()
    {
        lock (_lock)
        {
            _entries.Clear();
        }
    }

    /// <summary>Returns a snapshot of the environment no older than <see cref="Lifetime"/>.</summary>
    /// <param name="environment">The environment, or null for all of them.</param>
    /// <param name="scope">The environments the person sees; the snapshot holds nothing else.</param>
    /// <param name="cancellationToken">Stops this caller waiting; the shared build goes on for the others.</param>
    /// <returns>The snapshot.</returns>
    public Task<HomeResponse> GetAsync(string? environment, ReadScope scope, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(scope);

        var key = (environment ?? string.Empty, scope.Key);
        var now = clock.GetUtcNow();
        Task<HomeResponse> shared;

        lock (_lock)
        {
            if (_entries.TryGetValue(key, out var entry) && now - entry.StartedAt < Lifetime && !entry.Build.IsFaulted)
            {
                shared = entry.Build;
            }
            else
            {
                // Snapshots nobody asked for in a while go, so environments named once are not kept for ever.
                foreach (var old in _entries.Where(pair => now - pair.Value.StartedAt >= Lifetime).ToList())
                {
                    _entries.Remove(old.Key);
                }

                // The build belongs to everyone who waits for it, so no single caller can cancel it.
                shared = build(environment, scope, CancellationToken.None);
                _entries[key] = new Entry(now, shared);
            }
        }

        return shared.WaitAsync(cancellationToken);
    }

    // One shared build and when it started.
    private readonly record struct Entry(DateTimeOffset StartedAt, Task<HomeResponse> Build);
}
