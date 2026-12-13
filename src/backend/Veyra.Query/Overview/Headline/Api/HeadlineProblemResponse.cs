using Veyra.Query.Home;

namespace Veyra.Query.Overview.Headline.Api;

/// <summary>A problem card on the Overview (ADR 0081): an open incident or an alert in none, led by its worst alert.</summary>
/// <param name="Alert">The worst alert, which the card is about and its words are made from.</param>
/// <param name="IncidentId">The incident; null for an alert in none.</param>
/// <param name="IncidentKey">The incident's key, such as <c>INC-12</c>; null for an alert in none.</param>
/// <param name="Alerts">How many alerts are open in the problem.</param>
/// <param name="Others">The other things in the problem by name.</param>
/// <param name="AcknowledgedBy">Who is on it; null when nobody is.</param>
/// <param name="AcknowledgedAt">Since when someone is on it.</param>
public sealed record HeadlineProblemResponse(
    HomeAlertResponse Alert,
    Guid? IncidentId,
    string? IncidentKey,
    int Alerts,
    IReadOnlyList<string> Others,
    string? AcknowledgedBy,
    DateTimeOffset? AcknowledgedAt);
