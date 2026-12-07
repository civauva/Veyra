namespace Veyra.Alerting.Api;

/// <summary>Ignores what an incident is about for a while (ADR 0064): each of its open alerts' lines.</summary>
/// <param name="Hours">
/// How long the ignores last, from 1 to 168 hours. An incident's ignore always ends, so a line is not silenced and
/// forgotten from a notification.
/// </param>
public sealed record IncidentIgnoreRequest(int? Hours);
