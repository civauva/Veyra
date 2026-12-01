using Veyra.Core.Uptime;

namespace Veyra.Uptime.Checks;

/// <summary>Where a check stands between runs: its state, since when, and its failures in a row.</summary>
/// <param name="State">Whether its target answers.</param>
/// <param name="Since">Since when it has been in that state; <see langword="null"/> while waiting.</param>
/// <param name="Failures">Failures in a row since its last success.</param>
internal sealed record CheckStanding(UptimeState State, DateTimeOffset? Since, int Failures)
{
    /// <summary>A check that has not run yet.</summary>
    public static CheckStanding New { get; } = new(UptimeState.Waiting, null, 0);
}
