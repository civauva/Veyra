using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;

namespace Veyra.Mcp.Answers;

/// <summary>
/// Masks values shaped like secrets and personal data in text an AI agent is about to read (ADR 0084). It runs on
/// every string of every answer, whatever the agent's key allows: a key that may read log bodies still never reads a
/// password someone logged. It recognises shapes, not meaning, so a secret written as plain words passes; that is why
/// log bodies are hidden by default.
/// </summary>
internal static partial class Masking
{
    /// <summary>What a masked secret reads as.</summary>
    public const string Masked = "[masked]";

    private static readonly (Regex Pattern, MatchEvaluator Replace)[] _rules =
    [
        (PrivateKey(), _ => "[masked private key]"),
        (UrlPassword(), _ => Masked),
        (Bearer(), match => match.Groups["scheme"].Value + Masked),
        (Jwt(), _ => Masked),
        (ProviderKey(), _ => Masked),
        (NamedSecret(), match => match.Groups["name"].Value + match.Groups["separator"].Value + Masked),
        (Email(), _ => "[masked email]"),
        (Card(), match => IsCard(match.Value) ? "[masked card]" : match.Value),
        (Ipv6(), match => IsIpv6(match.Value) ? "[masked address]" : match.Value),
        (Ipv4(), _ => "[masked address]"),
    ];

    /// <summary>Masks one text.</summary>
    /// <param name="text">The text.</param>
    /// <returns>The text with each secret or personal value replaced, and how many were.</returns>
    public static (string Text, int Count) Mask(string text)
    {
        ArgumentNullException.ThrowIfNull(text);

        var count = 0;
        var masked = text;

        foreach (var (pattern, replace) in _rules)
        {
            masked = pattern.Replace(masked, match =>
            {
                var replaced = replace(match);

                if (!ReferenceEquals(replaced, match.Value) && replaced != match.Value)
                {
                    count++;
                }

                return replaced;
            });
        }

        return (masked, count);
    }

    // A card number passes the Luhn check; an order number or a timestamp of the same length rarely does.
    private static bool IsCard(string candidate)
    {
        var digits = candidate.Where(char.IsAsciiDigit).Select(digit => digit - '0').ToArray();

        if (digits.Length is < 13 or > 19 || digits[0] is < 3 or > 6)
        {
            return false;
        }

        var sum = 0;

        for (var index = 0; index < digits.Length; index++)
        {
            var digit = digits[digits.Length - 1 - index];

            if (index % 2 == 1)
            {
                digit *= 2;
                digit = digit > 9 ? digit - 9 : digit;
            }

            sum += digit;
        }

        return sum % 10 == 0;
    }

    private static bool IsIpv6(string candidate) =>
        candidate.Count(character => character == ':') >= 2
        && IPAddress.TryParse(candidate, out var address)
        && address.AddressFamily == AddressFamily.InterNetworkV6;

    [GeneratedRegex(
        @"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----",
        RegexOptions.CultureInvariant,
        100)]
    private static partial Regex PrivateKey();

    [GeneratedRegex(@"(?<=://[^/\s:@]+:)[^/\s@]+(?=@)", RegexOptions.CultureInvariant, 100)]
    private static partial Regex UrlPassword();

    [GeneratedRegex(
        @"(?<scheme>\b(?:bearer|basic)\s+)[A-Za-z0-9._~+/=-]{8,}",
        RegexOptions.CultureInvariant | RegexOptions.IgnoreCase,
        100)]
    private static partial Regex Bearer();

    [GeneratedRegex(@"\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}", RegexOptions.CultureInvariant, 100)]
    private static partial Regex Jwt();

    // Keys of common providers, and Veyra's own: AWS, GitHub, Anthropic and OpenAI, Slack, Google, Stripe, Veyra.
    [GeneratedRegex(
        @"\b(?:(?:AKIA|ASIA)[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}"
        + @"|sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}"
        + @"|(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}|v(?:yk|ya|bk)_[A-Za-z0-9_-]{40,})",
        RegexOptions.CultureInvariant,
        100)]
    private static partial Regex ProviderKey();

    // A value after a name that says it is secret: password=…, "client_secret": "…", Pwd=…;
    [GeneratedRegex(
        @"(?<name>\b(?:password|passwd|pwd|secret|client_secret|token|access_token|refresh_token|id_token"
        + @"|api[_-]?key|apikey|access[_-]?key|secret[_-]?key|auth[_-]?token|private[_-]?key|sas|sig)\b)"
        + @"(?<separator>""?\s*[:=]\s*""?)(?<value>[^\s;,""'&}\]]+)",
        RegexOptions.CultureInvariant | RegexOptions.IgnoreCase,
        100)]
    private static partial Regex NamedSecret();

    [GeneratedRegex(@"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b", RegexOptions.CultureInvariant, 100)]
    private static partial Regex Email();

    [GeneratedRegex(@"(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])", RegexOptions.CultureInvariant, 100)]
    private static partial Regex Card();

    [GeneratedRegex(@"(?<![\w:.])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?![\w:])", RegexOptions.CultureInvariant, 100)]
    private static partial Regex Ipv6();

    [GeneratedRegex(
        @"(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\.?\d)",
        RegexOptions.CultureInvariant,
        100)]
    private static partial Regex Ipv4();
}
