using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;

namespace Veyra.Mcp;

/// <summary>
/// Where a tool reaches Veyra's own REST API: the address the server listens on, on the loopback interface, so a
/// read never leaves the machine or passes the reverse proxy (ADR 0084).
/// </summary>
internal static class McpLoopback
{
    /// <summary>The address to read Veyra's API at.</summary>
    /// <param name="server">The running server.</param>
    /// <returns>The base address.</returns>
    public static Uri Address(IServer server)
    {
        ArgumentNullException.ThrowIfNull(server);

        var addresses = server.Features.Get<IServerAddressesFeature>()?.Addresses ?? [];
        var chosen = addresses.FirstOrDefault(address => address.StartsWith("http://", StringComparison.Ordinal))
            ?? addresses.FirstOrDefault();

        return chosen is null ? new Uri("http://localhost/") : Loopback(chosen);
    }

    /// <summary>A listening address with its host replaced by the loopback address.</summary>
    /// <param name="address">An address such as <c>http://+:8080</c> or <c>http://0.0.0.0:8080</c>.</param>
    /// <returns>The same scheme and port on 127.0.0.1.</returns>
    public static Uri Loopback(string address)
    {
        ArgumentNullException.ThrowIfNull(address);

        var scheme = address.Split("://", 2)[0];
        var rest = address.Split("://", 2)[^1];
        var colon = rest.LastIndexOf(':');
        var port = colon >= 0 ? rest[(colon + 1)..].TrimEnd('/') : scheme == "https" ? "443" : "80";

        return new Uri($"{scheme}://127.0.0.1:{port}/");
    }
}
