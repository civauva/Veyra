namespace Veyra.Query.Topology;

/// <summary>
/// How a call's target names a machine or a service (ADR 0043), shared by the map and an incident's likely cause
/// (ADR 0058) so both join a call to the same block.
/// </summary>
internal static class HostNames
{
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

    private static string FirstLabel(string name) => name.Split('.', ':', '\\')[0];
}
