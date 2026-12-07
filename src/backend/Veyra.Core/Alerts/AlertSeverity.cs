namespace Veyra.Core.Alerts;

/// <summary>
/// How serious an open alert is: its level, defined by what it obliges someone to do (ADR 0061). Higher is worse, so
/// every comparison, <c>Max</c>, <c>greatest</c>, and <c>severity DESC</c>, ranks the worst first. The words and
/// colours are the same on every screen.
/// </summary>
public enum AlertSeverity
{
    /// <summary>
    /// A recommendation: better when done. Never notified, joins no incident, and never counts against health. Drawn
    /// blue.
    /// </summary>
    Advice = 1,

    /// <summary>
    /// Needs care; nobody is harmed if it waits a day. Notified, and counts against health. Drawn amber.
    /// </summary>
    Warning = 2,

    /// <summary>
    /// Users are hurt or data is at risk now: act now. Notified, and counts against health and availability. Drawn
    /// red.
    /// </summary>
    Critical = 3,
}
