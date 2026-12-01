using System.Globalization;
using System.Net;
using Veyra.Core.Uptime;

namespace Veyra.Uptime.Checks;

/// <summary>
/// Reads a check an Editor sent: what each kind needs, the limits on its interval, timeout, and failures, and the
/// defaults for what was left out (ADR 0049).
/// </summary>
internal static class CheckRules
{
    /// <summary>The fewest seconds between runs.</summary>
    public const int MinInterval = 20;

    /// <summary>The most seconds between runs.</summary>
    public const int MaxInterval = 3_600;

    /// <summary>The most seconds a run may take.</summary>
    public const int MaxTimeout = 60;

    /// <summary>The most failures in a row a check may wait for before it is down.</summary>
    public const int MaxFailuresToDown = 10;

    private const int _maxNameLength = 100;

    private const int _maxTargetLength = 2_000;

    private const int _maxKeywordLength = 200;

    private const int _maxServiceLength = 256;

    /// <summary>Checks a check and fills in its defaults.</summary>
    /// <param name="input">The check as sent.</param>
    /// <returns>
    /// The settings and no problems; or no settings and, per field in the API's spelling, what is wrong with it.
    /// </returns>
    public static CheckValidation Validate(CheckInput input)
    {
        ArgumentNullException.ThrowIfNull(input);

        var problems = new Dictionary<string, string>(StringComparer.Ordinal);

        var environment = Required(input.Environment, "environment", "Choose the environment.", problems);
        var name = Required(input.Name, "name", "Give the check a name.", problems);
        var kind = input.Kind?.Trim().ToLowerInvariant() ?? "";

        if (!CheckKinds.All.Contains(kind))
        {
            problems["kind"] = "Choose what to check: HTTP(S), TCP, DNS, ping, or a Windows service.";
        }

        var target = (input.Target ?? "").Trim();

        if (target.Length == 0 || target.Length > _maxTargetLength)
        {
            problems["target"] = "Say what to check.";
        }

        var service = Optional(input.Service);
        var expectStatus = Optional(input.ExpectStatus);
        var keyword = Optional(input.Keyword);
        var expectAddress = Optional(input.ExpectAddress);

        if (!problems.ContainsKey("target"))
        {
            switch (kind)
            {
                case CheckKinds.Http:
                    CheckUrl(target, problems);
                    expectStatus = CheckStatus(expectStatus, problems);
                    CheckKeyword(keyword, problems);
                    break;

                case CheckKinds.Tcp:
                    CheckHostAndPort(target, problems);
                    break;

                case CheckKinds.Dns:
                    CheckHost(target, "Give a name to resolve, such as shop.example.com.", problems);
                    CheckAddress(expectAddress, problems);
                    break;

                case CheckKinds.Ping:
                    CheckHost(target, "Give a host name or an address to ping.", problems);
                    break;

                case CheckKinds.WindowsService:
                    CheckHost(target, "Give the name of the host the service runs on.", problems);
                    target = target.ToLowerInvariant();
                    break;
            }
        }

        if (kind == CheckKinds.WindowsService && (service is null || service.Length > _maxServiceLength))
        {
            problems["service"] = "Give the service's name, such as Spooler or Print Spooler.";
        }

        var interval = input.IntervalSeconds ?? 60;
        var timeout = input.TimeoutSeconds ?? 10;
        var failures = kind == CheckKinds.WindowsService ? 1 : input.FailuresToDown ?? 2;

        if (interval is < MinInterval or > MaxInterval)
        {
            problems["intervalSeconds"] = string.Create(
                CultureInfo.InvariantCulture,
                $"Run it every {MinInterval} seconds to {MaxInterval / 60} minutes.");
        }

        if (timeout < 1 || timeout > MaxTimeout || timeout >= interval)
        {
            problems["timeoutSeconds"] = string.Create(
                CultureInfo.InvariantCulture,
                $"Give it 1 to {MaxTimeout} seconds, less than the time between runs.");
        }

        if (failures is < 1 or > MaxFailuresToDown)
        {
            problems["failuresToDown"] = string.Create(
                CultureInfo.InvariantCulture,
                $"Count it down after 1 to {MaxFailuresToDown} failures in a row.");
        }

        // A Windows service is on its host, so it watches that host whatever was sent.
        var watches = kind == CheckKinds.WindowsService
            ? new CheckWatches(CheckWatches.Host, target)
            : Watches(input.Watches, problems);

        if (problems.Count > 0)
        {
            return new CheckValidation(null, problems);
        }

        var settings = new CheckSettings(
            environment!,
            name!,
            kind,
            target,
            kind == CheckKinds.WindowsService ? service : null,
            kind == CheckKinds.Http ? expectStatus : null,
            kind == CheckKinds.Http ? keyword : null,
            kind == CheckKinds.Dns ? expectAddress : null,
            interval,
            timeout,
            failures,
            input.Enabled ?? true,
            input.OnMap ?? false,
            watches);

        return new CheckValidation(settings, problems);
    }

    /// <summary>Splits a TCP check's target into its host and port.</summary>
    /// <param name="target">The target, such as <c>db-01:5432</c> or <c>[2001:db8::1]:443</c>.</param>
    /// <param name="host">The host, without brackets.</param>
    /// <param name="port">The port.</param>
    /// <returns>Whether the target is a host and a port.</returns>
    public static bool TrySplitHostAndPort(string target, out string host, out int port)
    {
        host = "";
        port = 0;

        var colon = target.LastIndexOf(':');

        if (colon <= 0 || colon == target.Length - 1)
        {
            return false;
        }

        host = target[..colon];

        if (host.StartsWith('[') && host.EndsWith(']'))
        {
            host = host[1..^1];
        }
        else if (host.Contains(':', StringComparison.Ordinal))
        {
            // An IPv6 address needs its brackets, or its last group would be read as the port.
            return false;
        }

        return int.TryParse(target[(colon + 1)..], NumberStyles.None, CultureInfo.InvariantCulture, out port)
            && port is >= 1 and <= 65_535
            && Uri.CheckHostName(host) != UriHostNameType.Unknown;
    }

    private static string? Required(
        string? value,
        string field,
        string message,
        Dictionary<string, string> problems)
    {
        var trimmed = value?.Trim();

        if (string.IsNullOrEmpty(trimmed) || trimmed.Length > _maxNameLength)
        {
            problems[field] = message;

            return null;
        }

        return trimmed;
    }

    private static string? Optional(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static CheckWatches? Watches(CheckWatchesInput? input, Dictionary<string, string> problems)
    {
        var kind = Optional(input?.Kind)?.ToLowerInvariant();
        var name = Optional(input?.Name);

        if (kind is null && name is null)
        {
            return null;
        }

        if ((kind != CheckWatches.Service && kind != CheckWatches.Host)
            || name is null
            || name.Length > _maxTargetLength)
        {
            problems["watches"] = "Choose the service or the host this check watches, or neither.";

            return null;
        }

        return new CheckWatches(kind, name);
    }

    private static void CheckUrl(string target, Dictionary<string, string> problems)
    {
        if (!Uri.TryCreate(target, UriKind.Absolute, out var url)
            || (url.Scheme != Uri.UriSchemeHttp && url.Scheme != Uri.UriSchemeHttps)
            || url.UserInfo.Length > 0)
        {
            problems["target"] = "Give a whole web address, such as https://shop.example.com/health, without a "
                + "user name or password in it.";
        }
    }

    private static string? CheckStatus(string? expectStatus, Dictionary<string, string> problems)
    {
        if (expectStatus is null)
        {
            return StatusRange.Default;
        }

        if (!StatusRange.TryParse(expectStatus, out var range))
        {
            problems["expectStatus"] = "Give a status, such as 200, or a range, such as 200-399.";

            return null;
        }

        return range.ToString();
    }

    private static void CheckKeyword(string? keyword, Dictionary<string, string> problems)
    {
        if (keyword is { Length: > _maxKeywordLength })
        {
            problems["keyword"] = string.Create(
                CultureInfo.InvariantCulture,
                $"Keep the text to {_maxKeywordLength} characters.");
        }
    }

    private static void CheckHostAndPort(string target, Dictionary<string, string> problems)
    {
        if (!TrySplitHostAndPort(target, out _, out _))
        {
            problems["target"] = "Give a host and a port, such as db-01:5432.";
        }
    }

    private static void CheckHost(string target, string message, Dictionary<string, string> problems)
    {
        if (Uri.CheckHostName(target) == UriHostNameType.Unknown)
        {
            problems["target"] = message;
        }
    }

    private static void CheckAddress(string? expectAddress, Dictionary<string, string> problems)
    {
        if (expectAddress is not null && !IPAddress.TryParse(expectAddress, out _))
        {
            problems["expectAddress"] = "Give an IP address, such as 203.0.113.10, or leave it empty.";
        }
    }
}
