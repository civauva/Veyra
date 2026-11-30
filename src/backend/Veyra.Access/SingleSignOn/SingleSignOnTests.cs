using System.Collections.Concurrent;
using Veyra.Access.Api;

namespace Veyra.Access.SingleSignOn;

/// <summary>
/// Each Admin's latest test sign-in (VEY-13), for ten minutes, in memory: it is read once by the Settings screen that
/// started it, and a restart only means testing again.
/// </summary>
/// <param name="clock">The time a test is kept and read.</param>
internal sealed class SingleSignOnTests(TimeProvider clock)
{
    private static readonly TimeSpan _kept = TimeSpan.FromMinutes(10);

    private readonly ConcurrentDictionary<Guid, (SingleSignOnTestResponse Test, DateTimeOffset At)> _tests = new();

    /// <summary>Keeps an Admin's test.</summary>
    /// <param name="adminId">The Admin.</param>
    /// <param name="test">What the test came to.</param>
    public void Keep(Guid adminId, SingleSignOnTestResponse test) => _tests[adminId] = (test, clock.GetUtcNow());

    /// <summary>An Admin's latest test, when it is younger than ten minutes.</summary>
    /// <param name="adminId">The Admin.</param>
    /// <returns>The test, or <see langword="null"/>.</returns>
    public SingleSignOnTestResponse? Latest(Guid adminId) =>
        _tests.TryGetValue(adminId, out var kept) && clock.GetUtcNow() - kept.At < _kept ? kept.Test : null;
}
