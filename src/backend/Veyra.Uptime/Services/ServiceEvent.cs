namespace Veyra.Uptime.Services;

/// <summary>A Service Control Manager event, read: which service on which host did what, and when.</summary>
/// <param name="Host">The host, in lower case.</param>
/// <param name="Key">The service's key name, such as <c>Spooler</c>, when the event carries it.</param>
/// <param name="Display">The service's display name, such as <c>Print Spooler</c>, in the host's language.</param>
/// <param name="Change">What the service did.</param>
/// <param name="At">When Windows wrote the event.</param>
internal sealed record ServiceEvent(string Host, string? Key, string? Display, ServiceChange Change, DateTimeOffset At)
{
    /// <summary>Whether the event is about the service a check names, by its key name or its display name.</summary>
    /// <param name="service">The service as the check names it.</param>
    /// <returns>Whether it is, in any case.</returns>
    public bool Matches(string service) =>
        string.Equals(Key, service, StringComparison.OrdinalIgnoreCase)
        || string.Equals(Display, service, StringComparison.OrdinalIgnoreCase);

    /// <summary>What the event says, for the check's results.</summary>
    public string Words => Change switch
    {
        ServiceChange.Running => "The service is running.",
        ServiceChange.Stopped => "The service stopped.",
        _ => "The service ended unexpectedly.",
    };
}
