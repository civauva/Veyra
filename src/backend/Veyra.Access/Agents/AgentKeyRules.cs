using System.Net;

namespace Veyra.Access.Agents;

/// <summary>What an agent key may be given, and where it may come from (ADR 0084).</summary>
internal static class AgentKeyRules
{
    /// <summary>The longest a key lasts: a forgotten key stops by itself.</summary>
    public const int MostDays = 90;

    /// <summary>The longest name.</summary>
    public const int NameLength = 100;

    /// <summary>The most networks one key lists.</summary>
    public const int MostNetworks = 20;

    /// <summary>What is wrong with a key an Admin asked for, in words to show them.</summary>
    /// <param name="input">The key asked for.</param>
    /// <returns>The first problem, or null when there is none.</returns>
    public static string? Problem(AgentKeyInput input)
    {
        ArgumentNullException.ThrowIfNull(input);

        if (string.IsNullOrWhiteSpace(input.Name))
        {
            return "Give the key a name.";
        }

        if (input.Name.Trim().Length > NameLength)
        {
            return $"A name has at most {NameLength} characters.";
        }

        if (input.TeamId == Guid.Empty)
        {
            return "Choose the team whose access the agent gets.";
        }

        if (input.ExpiresInDays is < 1 or > MostDays)
        {
            return $"A key lasts from 1 to {MostDays} days.";
        }

        if (input.AllowedNetworks.Count > MostNetworks)
        {
            return $"A key lists at most {MostNetworks} addresses or networks.";
        }

        foreach (var network in input.AllowedNetworks)
        {
            if (Parse(network) is null)
            {
                return $"\"{network}\" is not an address or a network such as 10.0.0.0/8.";
            }
        }

        return null;
    }

    /// <summary>Whether a request's address may use a key that lists these networks.</summary>
    /// <param name="networks">The key's networks; empty for any address.</param>
    /// <param name="remote">The request's address, after trusted proxies; null when unknown.</param>
    /// <returns>True when the list is empty or one of its networks holds the address.</returns>
    public static bool Allows(IReadOnlyList<string> networks, IPAddress? remote)
    {
        ArgumentNullException.ThrowIfNull(networks);

        if (networks.Count == 0)
        {
            return true;
        }

        if (remote is null)
        {
            return false;
        }

        var address = remote.IsIPv4MappedToIPv6 ? remote.MapToIPv4() : remote;

        return networks.Select(Parse).Any(network => network is { } known && known.Contains(address));
    }

    // A bare address is a network of one.
    private static IPNetwork? Parse(string text)
    {
        var trimmed = text.Trim();

        if (IPNetwork.TryParse(trimmed, out var network))
        {
            return network;
        }

        return IPAddress.TryParse(trimmed, out var address)
            ? new IPNetwork(address, address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork ? 32 : 128)
            : null;
    }
}
