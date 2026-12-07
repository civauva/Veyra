namespace Veyra.Alerting.Incidents;

/// <summary>What one run of the <see cref="IncidentSweep"/> did, for the Data flow screen (ADR 0045).</summary>
/// <param name="Resolved">Quiet incidents that resolved because their quiet period ended.</param>
/// <param name="Reminded">Reminders queued for Critical incidents nobody acknowledged.</param>
internal sealed record IncidentSweepResult(int Resolved, int Reminded);
