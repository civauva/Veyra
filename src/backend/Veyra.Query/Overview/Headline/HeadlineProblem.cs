using Veyra.Core.Alerts;

namespace Veyra.Query.Overview.Headline;

/// <summary>
/// One problem on the Overview's headline (ADR 0081): an open incident's alerts, or an alert in no incident, led by its
/// worst alert.
/// </summary>
/// <param name="IncidentId">The incident; null for an alert in none.</param>
/// <param name="Lead">The worst alert, the oldest of the worst: the one the card is about.</param>
/// <param name="Alerts">Every open alert of the problem, the lead first.</param>
/// <param name="Others">The other things in the problem by name, in the order their alerts opened.</param>
/// <param name="AcknowledgedBy">Who is on it; null when nobody is.</param>
/// <param name="AcknowledgedAt">Since when; null when nobody is on it.</param>
internal sealed record HeadlineProblem(
    Guid? IncidentId,
    AlertState Lead,
    IReadOnlyList<AlertState> Alerts,
    IReadOnlyList<string> Others,
    string? AcknowledgedBy,
    DateTimeOffset? AcknowledgedAt)
{
    /// <summary>The problem's level: its lead alert's.</summary>
    public AlertSeverity Level => Lead.Severity;
}
