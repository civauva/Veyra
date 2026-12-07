using System.Text.RegularExpressions;

namespace Veyra.Core.LogQueries;

/// <summary>
/// The rules for the names of indexed properties (ADR 0060, section 4). A name is written into each index's
/// definition, so it is kept to the characters attribute keys use.
/// </summary>
public static partial class LogPropertyNames
{
    /// <summary>How many properties may be indexed at once; each one costs every write a little.</summary>
    public const int Most = 10;

    /// <summary>The longest name.</summary>
    public const int Longest = 100;

    /// <summary>Whether a name may be indexed.</summary>
    /// <param name="name">The attribute's key.</param>
    /// <returns>
    /// <see langword="true"/> for 1 to 100 letters, digits, and <c>. _ - / @</c>, the characters of OpenTelemetry's
    /// attribute names and of the properties of structured logging libraries.
    /// </returns>
    public static bool IsValid(string? name) => name is { Length: > 0 and <= Longest } && Pattern().IsMatch(name);

    [GeneratedRegex("^[A-Za-z0-9._/@-]+$", RegexOptions.CultureInvariant)]
    private static partial Regex Pattern();
}
