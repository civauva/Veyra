using Veyra.Core.Alerts;

namespace Veyra.Alerting.NotReporting;

/// <summary>
/// Decides whether a database server or host that stopped reporting raises an alert, and how loud (VEY-249). Pure
/// logic, tested without a database.
/// </summary>
internal static class NotReportingRule
{
    /// <summary>How long without a figure opens an alert: five reads of a minute, missed.</summary>
    public static readonly TimeSpan OpenAfter = TimeSpan.FromMinutes(5);

    /// <summary>
    /// How new the figures must be to close an open alert: an agent sends every 15 to 60 seconds, so figures this new
    /// mean they flow again, and a server that sends once and stops does not close and open its alert in turns.
    /// </summary>
    public static readonly TimeSpan ClearWithin = TimeSpan.FromMinutes(2);

    /// <summary>How long a server just added or changed is given before it counts as silent.</summary>
    public static readonly TimeSpan Grace = TimeSpan.FromMinutes(10);

    /// <summary>
    /// How long a block may have been silent and still open an alert. One silent longer before the rule first judged
    /// it, such as a machine retired last week, is left to the inventory, so an update to Veyra raises no alert about
    /// what went away long ago. An alert already open stays open.
    /// </summary>
    public static readonly TimeSpan Forgotten = TimeSpan.FromDays(1);

    /// <summary>Returns the level the alert should have now.</summary>
    /// <param name="lastSeen">When its figures last arrived; <see langword="null"/> for never.</param>
    /// <param name="knownSince">
    /// When Veyra first knew of it: when it was added or last changed on Settings, or first sent.
    /// </param>
    /// <param name="cause">Why it is silent, as far as Veyra can tell.</param>
    /// <param name="open">Whether its alert is open.</param>
    /// <param name="now">The current time.</param>
    /// <returns>
    /// Critical when it is down, unreachable, or its agent stopped: nothing about it is watched, and its own alerts
    /// cannot fire (ADR 0061). A warning when it answers but refuses the agent: it may be well, but it is unwatched
    /// until the login, certificate, or grant is fixed. <see langword="null"/> while it reports.
    /// </returns>
    public static AlertSeverity? Evaluate(
        DateTimeOffset? lastSeen,
        DateTimeOffset knownSince,
        NotReportingCause cause,
        bool open,
        DateTimeOffset now)
    {
        if (!open && now - knownSince < Grace)
        {
            return null;
        }

        var silent = now - (lastSeen ?? knownSince);

        if (open ? silent <= ClearWithin : silent < OpenAfter || silent > Forgotten)
        {
            return null;
        }

        return cause is NotReportingCause.Refused or NotReportingCause.NotSetUp
            ? AlertSeverity.Warning
            : AlertSeverity.Critical;
    }

    /// <summary>How many whole minutes it has been silent, the alert's measurement.</summary>
    /// <param name="lastSeen">When its figures last arrived; <see langword="null"/> for never.</param>
    /// <param name="knownSince">When Veyra first knew of it.</param>
    /// <param name="now">The current time.</param>
    /// <returns>The minutes.</returns>
    public static double MinutesSilent(DateTimeOffset? lastSeen, DateTimeOffset knownSince, DateTimeOffset now) =>
        Math.Floor((now - (lastSeen ?? knownSince)).TotalMinutes);
}
