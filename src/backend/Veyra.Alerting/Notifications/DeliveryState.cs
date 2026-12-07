namespace Veyra.Alerting.Notifications;

/// <summary>Where one message to one channel stands. The numbers are stored in <c>alerting.delivery</c>.</summary>
public enum DeliveryState
{
    /// <summary>Not sent yet: waiting for its first or its next try.</summary>
    Pending = 0,

    /// <summary>The channel accepted it.</summary>
    Sent = 1,

    /// <summary>Every try failed; Veyra stopped trying.</summary>
    Failed = 2,

    /// <summary>
    /// Not sent, because nothing needed it any more: it resolved within the wait, someone acknowledged it, or it
    /// resolved (ADR 0064). Kept, with the reason, so a person can see why nothing came.
    /// </summary>
    Skipped = 3,
}
