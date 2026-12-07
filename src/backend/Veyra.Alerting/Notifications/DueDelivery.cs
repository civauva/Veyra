using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// A delivery the dispatcher has claimed, with everything needed to send it: a message about an alert event, or one
/// about an incident (ADR 0064).
/// </summary>
/// <param name="Id">The delivery's ID.</param>
/// <param name="Attempt">The number of this try, from 1.</param>
/// <param name="Event">The alert event it reports; <see langword="null"/> for a message about an incident.</param>
/// <param name="Alert">The alert as it is now; <see langword="null"/> for a message about an incident.</param>
/// <param name="Channel">The channel it goes to.</param>
/// <param name="IncidentId">The incident it is about, or the incident of its alert (ADR 0026); null for none.</param>
/// <param name="IncidentNumber">That incident's number.</param>
/// <param name="FirstNotice">
/// Whether the event is the first the channels hear of the alert: no earlier event of it was a warning or critical, as
/// for an alert that climbs from advice (ADR 0061), so the message says what opened.
/// </param>
/// <param name="Notice">What a message about an incident tells; <see langword="null"/> for an alert event.</param>
/// <param name="Incident">
/// The incident as it is now, with its alerts, for a message about an incident: messages are built when they are sent,
/// so they say what is true then.
/// </param>
internal sealed record DueDelivery(
    long Id,
    int Attempt,
    AlertEvent? Event,
    AlertState? Alert,
    NotificationChannel Channel,
    Guid? IncidentId = null,
    long? IncidentNumber = null,
    bool FirstNotice = false,
    IncidentNotice? Notice = null,
    IncidentSnapshot? Incident = null);
