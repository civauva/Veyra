using System.Net;
using System.Net.Sockets;

namespace Veyra.Access.Api;

/// <summary>Which sign-in attempts share one rate limit (ADR 0008).</summary>
internal static class SignInRateLimit
{
    // An IPv6 network of a household or a server is a /64: one sender holds all of its addresses.
    private const int _ipv6PrefixBytes = 8;

    /// <summary>
    /// The partition of an address: an IPv4 address on its own, an IPv6 address by its /64 network. Counting each IPv6
    /// address apart would let one sender use a new address for every attempt.
    /// </summary>
    /// <param name="address">The client address, after the reverse proxy's headers were read.</param>
    /// <returns>The partition key.</returns>
    public static string Partition(IPAddress? address)
    {
        if (address is null)
        {
            return "unknown";
        }

        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        if (address.AddressFamily != AddressFamily.InterNetworkV6)
        {
            return address.ToString();
        }

        var bytes = address.GetAddressBytes();
        Array.Clear(bytes, _ipv6PrefixBytes, bytes.Length - _ipv6PrefixBytes);

        return $"{new IPAddress(bytes)}/64";
    }
}
