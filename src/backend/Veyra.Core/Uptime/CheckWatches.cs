namespace Veyra.Core.Uptime;

/// <summary>
/// What an uptime check watches: a service that sends telemetry, or a host (VEY-150). It ties the check to that
/// block, so the service's or host's page lists the check and the topology map draws a line between them.
/// </summary>
/// <param name="Kind"><see cref="Service"/> or <see cref="Host"/>.</param>
/// <param name="Name">The service's <c>service.name</c>, or the host's name.</param>
public sealed record CheckWatches(string Kind, string Name)
{
    /// <summary>A service that sends telemetry, by its <c>service.name</c>.</summary>
    public const string Service = "service";

    /// <summary>A host, by its name; a Windows service check always watches its own host.</summary>
    public const string Host = "host";

    /// <summary>Reads what a check watches as the API's <c>watches</c> parameter spells it.</summary>
    /// <param name="value">For example <c>service:shop-api</c> or <c>host:web-01</c>.</param>
    /// <param name="watches">What it names, with the kind in lower case.</param>
    /// <returns>Whether the value is a kind, a colon, and a name.</returns>
    public static bool TryParse(string? value, out CheckWatches watches)
    {
        watches = new CheckWatches("", "");

        var colon = value?.IndexOf(':', StringComparison.Ordinal) ?? -1;

        if (value is null || colon <= 0)
        {
            return false;
        }

        var kind = value[..colon].Trim().ToLowerInvariant();
        var name = value[(colon + 1)..].Trim();

        if ((kind != Service && kind != Host) || name.Length == 0)
        {
            return false;
        }

        watches = new CheckWatches(kind, name);

        return true;
    }
}
