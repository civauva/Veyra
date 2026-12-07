using System.Globalization;
using System.Text.RegularExpressions;

namespace Veyra.Core.LogQueries;

/// <summary>
/// Which attribute values a log query compares as numbers (ADR 0060). The database's <c>storage.as_number</c> reads
/// exactly the same texts, so a comparison means the same in a search and in memory.
/// </summary>
/// <remarks>
/// A number is plain decimal notation with an optional exponent of one or two digits, at most
/// <see cref="MaxLength"/> characters: so every number fits a <c>double precision</c>, and no stored text can make the
/// database's conversion fail.
/// </remarks>
public static partial class LogQueryNumbers
{
    /// <summary>The longest text read as a number.</summary>
    public const int MaxLength = 32;

    /// <summary>The pattern a number matches, in a form both .NET and PostgreSQL read alike.</summary>
    public const string Pattern = @"^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]{1,2})?$";

    /// <summary>Reads a text as a number, as the database would.</summary>
    /// <param name="text">The text.</param>
    /// <param name="number">The number.</param>
    /// <returns><see langword="false"/> when the text is not a number.</returns>
    public static bool TryParse(string? text, out double number)
    {
        number = 0;

        // .NET reads $ as the end or just before a last line break; the database reads it as the end only.
        return text is { Length: > 0 and <= MaxLength }
            && text[^1] != '\n'
            && NumberPattern().IsMatch(text)
            && double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out number);
    }

    [GeneratedRegex(Pattern, RegexOptions.CultureInvariant)]
    private static partial Regex NumberPattern();
}
