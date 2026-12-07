using System.Text.RegularExpressions;

namespace Veyra.Query.Logs.Lines;

/// <summary>
/// A message's fixed parts, which find the lines like it whatever their IDs and numbers (ADR 0062). The parts are what
/// is left of the first line once GUIDs, quoted text, long hex, and numbers are taken out, as issues normalise a
/// message (ADR 0036); the longest three are looked for as phrases, through the word index.
/// </summary>
internal static partial class LineShape
{
    // The most phrases a shape keeps: each adds words the index looks up hour by hour.
    private const int _mostParts = 3;

    // Where a variable stood; never in a message.
    private const char _gap = '\u0001';

    /// <summary>
    /// The fixed parts of a message, the longest three in the order they appear.
    /// </summary>
    /// <param name="body">The message.</param>
    /// <returns>The parts; empty when nothing in the message is fixed.</returns>
    public static IReadOnlyList<string> Of(string body)
    {
        ArgumentNullException.ThrowIfNull(body);

        var line = body.Split('\n', 2)[0];
        line = GuidRule().Replace(line, _gap.ToString());
        line = QuotedRule().Replace(line, _gap.ToString());
        line = HexRule().Replace(line, _gap.ToString());
        line = NumberRule().Replace(line, _gap.ToString());

        var parts = line
            .Split(_gap)
            .Select((part, index) => (Text: Clean(part), Index: index))
            .Where(part => WordRule().IsMatch(part.Text))
            .ToList();

        return parts
            .OrderByDescending(part => part.Text.Length)
            .Take(_mostParts)
            .OrderBy(part => part.Index)
            .Select(part => part.Text)
            .ToList();
    }

    /// <summary>
    /// The query that finds the service's lines with these parts in its environment, as Explore takes it.
    /// </summary>
    /// <param name="service">The service.</param>
    /// <param name="environment">The environment, or <see langword="null"/> when the line names none.</param>
    /// <param name="parts">The parts from <see cref="Of"/>.</param>
    /// <returns>The query.</returns>
    public static string Query(string service, string? environment, IReadOnlyList<string> parts)
    {
        ArgumentNullException.ThrowIfNull(service);
        ArgumentNullException.ThrowIfNull(parts);

        string[] fields = environment is null
            ? [$"service:{Value(service)}"]
            : [$"service:{Value(service)}", $"env:{Value(environment)}"];

        return string.Join(' ', [.. fields, .. parts.Select(part => $"\"{part}\"")]);
    }

    // A value with a space is quoted, as the query bar reads it.
    private static string Value(string value) =>
        value.Any(char.IsWhiteSpace) ? $"\"{value.Replace("\"", "", StringComparison.Ordinal)}\"" : value;

    // A part starts at its first letter or digit, so the punctuation a variable left behind goes, and keeps its end.
    private static string Clean(string part)
    {
        var text = SpaceRule().Replace(part, " ").Trim().Replace("\"", "", StringComparison.Ordinal);
        var start = text.TakeWhile(letter => !char.IsLetterOrDigit(letter)).Count();

        return text[start..];
    }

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

    // A part worth looking for has a word of three letters or more.
    [GeneratedRegex(@"\p{L}{3,}")]
    private static partial Regex WordRule();
}
