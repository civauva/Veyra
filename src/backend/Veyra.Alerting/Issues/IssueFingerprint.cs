using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Veyra.Alerting.Issues;

/// <summary>
/// What makes errors one issue (VEY-98, ADR 0036): the service, the exception's type, and the function in the
/// application's own code where it was caught (<c>code.function.name</c>). Without a function, the message stands in,
/// with its values taken out, so "Order 12 not found" and "Order 345 not found" stay one issue. A sender can name the
/// issue itself with <c>error.fingerprint</c>.
/// </summary>
/// <param name="Key">The issue's key: 32 hexadecimal characters, the same for every error of the issue.</param>
/// <param name="Type">The exception's type, such as <c>System.TimeoutException</c>.</param>
/// <param name="Function">The function it was caught in, or <see langword="null"/>.</param>
/// <param name="Message">The message with its values taken out, at most 200 characters, for the issue's title.</param>
internal sealed partial record IssueFingerprint(string Key, string Type, string? Function, string Message)
{
    /// <summary>The longest message kept.</summary>
    public const int MaxMessage = 200;

    /// <summary>Works out a record's issue.</summary>
    /// <param name="service">The service that wrote the record.</param>
    /// <param name="attributes">The record's attributes.</param>
    /// <param name="body">The record's message, used when the exception has none.</param>
    /// <returns>The issue, or <see langword="null"/> for a record without an exception.</returns>
    public static IssueFingerprint? Of(string service, IReadOnlyDictionary<string, string> attributes, string body)
    {
        ArgumentNullException.ThrowIfNull(service);
        ArgumentNullException.ThrowIfNull(attributes);

        if (!attributes.TryGetValue("exception.type", out var type) || string.IsNullOrWhiteSpace(type))
        {
            return null;
        }

        var function = attributes.GetValueOrDefault("code.function.name")
            ?? attributes.GetValueOrDefault("code.function");
        function = string.IsNullOrWhiteSpace(function) ? null : function.Trim();
        var message = Normalize(attributes.GetValueOrDefault("exception.message") ?? body ?? string.Empty);
        var kind = attributes.TryGetValue("error.fingerprint", out var named) && !string.IsNullOrWhiteSpace(named)
            ? $"named:{named.Trim()}"
            : function is null
                ? $"{type.Trim()}|message:{message}"
                : $"{type.Trim()}|function:{function}";

        return new IssueFingerprint(Hash($"{service}\n{kind}"), type.Trim(), function, message);
    }

    /// <summary>
    /// A message with its values taken out: the first line, ids and quoted text replaced, numbers replaced, spaces
    /// collapsed, at most <see cref="MaxMessage"/> characters.
    /// </summary>
    /// <param name="message">The message.</param>
    /// <returns>The message as one kind of error says it.</returns>
    public static string Normalize(string message)
    {
        ArgumentNullException.ThrowIfNull(message);

        var line = message.Split('\n', 2)[0].Trim();
        line = GuidRule().Replace(line, "<id>");
        line = QuotedRule().Replace(line, "<text>");
        line = HexRule().Replace(line, "<id>");
        line = NumberRule().Replace(line, "<n>");
        line = SpaceRule().Replace(line, " ");

        return line.Length <= MaxMessage ? line : line[..MaxMessage];
    }

    private static string Hash(string text) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text)))[..32];

    [GeneratedRegex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")]
    private static partial Regex GuidRule();

    [GeneratedRegex("'[^']*'|\"[^\"]*\"")]
    private static partial Regex QuotedRule();

    [GeneratedRegex(@"\b[0-9a-fA-F]{16,}\b")]
    private static partial Regex HexRule();

    [GeneratedRegex(@"\b\d+(\.\d+)?\b")]
    private static partial Regex NumberRule();

    [GeneratedRegex(@"\s+")]
    private static partial Regex SpaceRule();
}
