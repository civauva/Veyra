using System.Net;
using System.Net.Sockets;

namespace Veyra.Uptime.Probes;

/// <summary>
/// Keeps checks away from link-local addresses (ADR 0049). Cloud providers serve an instance's secrets on one, such as
/// 169.254.169.254, so a check there could turn Veyra into a way of reading them.
/// </summary>
/// <remarks>
/// The same address can be written in IPv6 (VEY-247): mapped (<c>::ffff:169.254.169.254</c>), translated by NAT64
/// (<c>64:ff9b::a9fe:a9fe</c>, and the local-use <c>64:ff9b:1::/48</c>), or inside a 6to4 address
/// (<c>2002:a9fe:a9fe::</c>). Each is read back to its IPv4 address first. AWS also serves its instance metadata on
/// <c>fd00:ec2::254</c>, which is refused by name.
/// </remarks>
internal static class AddressGuard
{
    /// <summary>The words a refused run reports.</summary>
    public const string Refused = "Veyra does not check link-local addresses, where cloud providers serve secrets.";

    // AWS's instance metadata service on IPv6, on Nitro instances.
    private static readonly IPAddress _awsMetadata = IPAddress.Parse("fd00:ec2::254");

    /// <summary>Whether a check may not connect to an address.</summary>
    /// <param name="address">The address a name resolved to, or the one given.</param>
    /// <returns>Whether it is link-local, unspecified, or a cloud's metadata address.</returns>
    public static bool IsRefused(IPAddress address)
    {
        ArgumentNullException.ThrowIfNull(address);

        if (address.AddressFamily == AddressFamily.InterNetworkV6)
        {
            if (address.Equals(_awsMetadata))
            {
                return true;
            }

            address = EmbeddedIPv4(address) ?? address;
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

    /// <summary>The IPv4 address an IPv6 address carries, when it is mapped, NAT64, or 6to4; otherwise null.</summary>
    private static IPAddress? EmbeddedIPv4(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6)
        {
            return address.MapToIPv4();
        }

        var bytes = address.GetAddressBytes();

        // 64:ff9b::/96, the well-known NAT64 prefix: the IPv4 address is the last 32 bits.
        var wellKnown = bytes[0] == 0x00 && bytes[1] == 0x64 && bytes[2] == 0xff && bytes[3] == 0x9b
            && bytes.AsSpan(4, 8).IndexOfAnyExcept((byte)0) < 0;

        // 64:ff9b:1::/48, the local-use NAT64 prefix; a /96 inside it holds the IPv4 address in the last 32 bits.
        var localUse = bytes[0] == 0x00 && bytes[1] == 0x64 && bytes[2] == 0xff && bytes[3] == 0x9b
            && bytes[4] == 0x00 && bytes[5] == 0x01;

        if (wellKnown || localUse)
        {
            return new IPAddress(bytes.AsSpan(12, 4));
        }

        // 2002::/16, 6to4: the IPv4 address follows the prefix.
        if (bytes[0] == 0x20 && bytes[1] == 0x02)
        {
            return new IPAddress(bytes.AsSpan(2, 4));
        }

        return null;
    }
}
