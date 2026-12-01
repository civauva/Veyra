using System.Net;
using System.Net.Sockets;

namespace Veyra.Uptime.Probes;

/// <summary>
/// Keeps checks away from link-local addresses (ADR 0049). Cloud providers serve an instance's secrets on one, such as
/// 169.254.169.254, so a check there could turn Veyra into a way of reading them.
/// </summary>
internal static class AddressGuard
{
    /// <summary>The words a refused run reports.</summary>
    public const string Refused = "Veyra does not check link-local addresses, where cloud providers serve secrets.";

    /// <summary>Whether a check may not connect to an address.</summary>
    /// <param name="address">The address a name resolved to, or the one given.</param>
    /// <returns>Whether it is link-local or unspecified.</returns>
    public static bool IsRefused(IPAddress address)
    {
        ArgumentNullException.ThrowIfNull(address);

        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        if (address.Equals(IPAddress.Any) || address.Equals(IPAddress.IPv6Any))
        {
            return true;
        }

        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            var bytes = address.GetAddressBytes();

            return bytes[0] == 169 && bytes[1] == 254;
        }

        return address.IsIPv6LinkLocal;
    }
}
