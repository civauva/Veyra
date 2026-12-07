using System.Net;

namespace Veyra.Query.Topology;

/// <summary>
/// How a call's target names a machine or a service (ADR 0043), shared by the map and an incident's likely cause
/// (ADR 0058) so both join a call to the same block.
/// </summary>
internal static class HostNames
{
    // The names of the local machine of whoever connects, as connection strings write it.
    private static readonly HashSet<string> _local = new(StringComparer.OrdinalIgnoreCase)
    {
        "localhost",
        ".",
        "(local)",
    };

    /// <summary>
    /// Whether two names are of one machine: equal, or equal in their first label, without a port or an instance.
    /// </summary>
    /// <param name="a">One name, such as <c>sql-01.corp:1433</c>.</param>
    /// <param name="b">The other, such as <c>SQL-01</c>.</param>
    /// <returns>True when they name one machine.</returns>
    public static bool Same(string a, string b)
    {
        ArgumentNullException.ThrowIfNull(a);
        ArgumentNullException.ThrowIfNull(b);

        return a.Equals(b, StringComparison.OrdinalIgnoreCase)
            || FirstLabel(a).Equals(FirstLabel(b), StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Whether an HTTP call's host names a service: its whole name or its first label, without a port.</summary>
    /// <param name="host">The host the call went to, such as <c>orders-api.shop.svc:8080</c>.</param>
    /// <param name="service">The service's name.</param>
    /// <returns>True when the host is the service.</returns>
    public static bool NamesService(string host, string service)
    {
        ArgumentNullException.ThrowIfNull(host);
        ArgumentNullException.ThrowIfNull(service);

        var name = host.Split(':')[0];

        return service.Equals(name, StringComparison.OrdinalIgnoreCase)
            || service.Equals(name.Split('.')[0], StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Whether two host names are of one machine (ADR 0068): equal ignoring case, or one is a short name, without a
    /// dot, equal to the other's first label. IP addresses are compared whole, so <c>10.0.0.5</c> is not <c>10</c>.
    /// </summary>
    /// <param name="a">One machine's name, such as <c>APP-01</c>.</param>
    /// <param name="b">The other, such as <c>app-01.corp.local</c>.</param>
    /// <returns>True when they name one machine.</returns>
    public static bool SameMachine(string a, string b)
    {
        ArgumentNullException.ThrowIfNull(a);
        ArgumentNullException.ThrowIfNull(b);

        if (a.Equals(b, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (IPAddress.TryParse(a, out _) || IPAddress.TryParse(b, out _))
        {
            return false;
        }

        return ShortNameOf(a, b) || ShortNameOf(b, a);
    }

    /// <summary>
    /// The machine and instance a server address names (ADR 0068), as a connection string or a span gives it:
    /// without <c>tcp:</c>, a port (<c>,1433</c> or <c>:1433</c>), or an IPv6 address's brackets.
    /// </summary>
    /// <param name="address">The address, such as <c>tcp:sqlhost\SHOP,50000</c> or <c>[::1]:5432</c>.</param>
    /// <returns>Its machine, its instance, and whether it is the local machine or an IP address.</returns>
    public static ServerAddress Address(string address)
    {
        ArgumentNullException.ThrowIfNull(address);

        var rest = address.Trim();

        if (rest.StartsWith("tcp:", StringComparison.OrdinalIgnoreCase))
        {
            rest = rest[4..];
        }

        var comma = rest.IndexOf(',', StringComparison.Ordinal);

        if (comma >= 0)
        {
            rest = rest[..comma];
        }

        string? instance = null;
        var slash = rest.IndexOf('\\', StringComparison.Ordinal);

        if (slash >= 0)
        {
            instance = rest[(slash + 1)..] is { Length: > 0 } named ? named : null;
            rest = rest[..slash];
        }

        // A bracketed IPv6 address may carry a port after its bracket; a bare one is all colons.
        if (rest.StartsWith('[') && rest.IndexOf(']', StringComparison.Ordinal) is var close and > 0)
        {
            rest = rest[1..close];
        }
        else if (!IPAddress.TryParse(rest, out _) && rest.LastIndexOf(':') is var colon and > 0)
        {
            rest = rest[..colon];
        }

        var isIp = IPAddress.TryParse(rest, out var ip);
        var isLocal = isIp ? IPAddress.IsLoopback(ip!) : _local.Contains(rest);

        return new ServerAddress(rest, instance, isLocal, isIp);
    }

    private static string FirstLabel(string name) => name.Split('.', ':', '\\')[0];

    // Whether a short name, without a dot, is the first label of a full one.
    private static bool ShortNameOf(string name, string full) =>
        !name.Contains('.', StringComparison.Ordinal)
        && name.Equals(FirstLabel(full), StringComparison.OrdinalIgnoreCase);
}
