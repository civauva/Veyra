using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace Veyra.Api;

/// <summary>
/// Whose <c>X-Forwarded-For</c> and <c>X-Forwarded-Proto</c> Veyra believes: the reverse proxy's, which reaches it from
/// the machine or the Compose network. A header from anyone else is ignored, so a client cannot pick its own address
/// for the sign-in history and the rate limits, or claim HTTPS.
/// </summary>
internal static class TrustedProxies
{
    /// <summary>The configuration key; the environment sets it as <c>VEYRA_TRUSTED_PROXIES</c>.</summary>
    public const string ConfigurationKey = "Veyra:TrustedProxies";

    // Loopback and the private ranges, where a reverse proxy on the same machine or network reaches Veyra from.
    private static readonly string[] _defaults =
    [
        "127.0.0.0/8",
        "::1/128",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "fc00::/7",
    ];

    /// <summary>Reads both headers from trusted proxies only.</summary>
    /// <param name="options">The forwarded headers options to set.</param>
    /// <param name="networks">
    /// Comma-separated networks or addresses, such as <c>10.0.0.0/8, 2001:db8::1</c>; empty for loopback and the
    /// private networks.
    /// </param>
    /// <exception cref="InvalidOperationException">An entry is neither a network nor an address.</exception>
    public static void Configure(ForwardedHeadersOptions options, string? networks)
    {
        ArgumentNullException.ThrowIfNull(options);

        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();

        foreach (var network in Networks(networks))
        {
            options.KnownIPNetworks.Add(network);
        }
    }

    /// <summary>The networks a setting names, or loopback and the private networks when it is empty.</summary>
    /// <param name="networks">Comma-separated networks or addresses, or nothing.</param>
    /// <returns>The networks.</returns>
    /// <exception cref="InvalidOperationException">An entry is neither a network nor an address.</exception>
    public static IReadOnlyList<System.Net.IPNetwork> Networks(string? networks)
    {
        var entries = string.IsNullOrWhiteSpace(networks)
            ? _defaults
            : networks.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        return [.. entries.Select(Parse)];
    }

    // A single address is a network of its own: /32 or /128.
    private static System.Net.IPNetwork Parse(string entry)
    {
        if (System.Net.IPNetwork.TryParse(entry, out var network))
        {
            return network;
        }

        if (IPAddress.TryParse(entry, out var address))
        {
            return new System.Net.IPNetwork(address, address.GetAddressBytes().Length * 8);
        }

        throw new InvalidOperationException(
            $"VEYRA_TRUSTED_PROXIES ({ConfigurationKey}) holds '{entry}', which is neither a network such as "
            + "10.0.0.0/8 nor an address.");
    }
}
