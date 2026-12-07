using System.Globalization;
using System.Text;

namespace Veyra.Core.Telemetry;

/// <summary>
/// A log line's message template and its event type (ADR 0060, section 6), as Seq groups lines: every line written
/// from the same template, such as <c>Order {OrderId} paid in {Elapsed} ms</c>, has the same type, whatever its values.
/// </summary>
/// <param name="Type">The event type: the 64-bit FNV-1a hash of the template's UTF-8 text.</param>
/// <param name="Text">The template's text.</param>
public sealed record LogTemplate(long Type, string Text)
{
    /// <summary>The attribute Microsoft.Extensions.Logging puts its template in.</summary>
    public const string OriginalFormatKey = "{OriginalFormat}";

    /// <summary>The attribute Serilog's OpenTelemetry sink puts its template in.</summary>
    public const string SerilogKey = "message_template.text";

    private const ulong _offsetBasis = 14695981039346656037;

    private const ulong _prime = 1099511628211;

    /// <summary>The template of a text, with its type.</summary>
    /// <param name="text">The template's text.</param>
    /// <returns>The template.</returns>
    public static LogTemplate Of(string text) => new(Hash(text), text);

    /// <summary>
    /// Takes the template out of a line's attributes, where a sender put it, so its text is stored once with its type
    /// and not on every line.
    /// </summary>
    /// <param name="attributes">The line's attributes; the template's attribute is removed.</param>
    /// <returns>The template, or <see langword="null"/> when the line has none.</returns>
    public static LogTemplate? Take(IDictionary<string, string> attributes)
    {
        ArgumentNullException.ThrowIfNull(attributes);

        LogTemplate? template = null;

        foreach (var key in (ReadOnlySpan<string>)[OriginalFormatKey, SerilogKey])
        {
            if (attributes.Remove(key, out var text) && template is null && !string.IsNullOrEmpty(text))
            {
                template = Of(text);
            }
        }

        return template;
    }

    /// <summary>
    /// The 64-bit FNV-1a hash of a text's UTF-8 bytes. Its result is fixed by its specification, so a type stored
    /// today is the same type in any later version; it allocates nothing.
    /// </summary>
    /// <param name="text">The text.</param>
    /// <returns>The hash, as a signed number for PostgreSQL's <c>bigint</c>.</returns>
    public static long Hash(string text)
    {
        ArgumentNullException.ThrowIfNull(text);

        var hash = _offsetBasis;
        Span<byte> bytes = stackalloc byte[4];

        foreach (var rune in text.EnumerateRunes())
        {
            var length = rune.EncodeToUtf8(bytes);

            for (var index = 0; index < length; index++)
            {
                hash = (hash ^ bytes[index]) * _prime;
            }
        }

        return unchecked((long)hash);
    }

    /// <summary>
    /// A type as the screens and queries write it: 16 hexadecimal digits, such as <c>9f0c3a1b2c4d5e6f</c>.
    /// </summary>
    /// <param name="type">The type.</param>
    /// <returns>Its text.</returns>
    public static string Hex(long type) => unchecked((ulong)type).ToString("x16", CultureInfo.InvariantCulture);

    /// <summary>Reads a type as <see cref="Hex"/> writes it, in either case, with or without leading zeros.</summary>
    /// <param name="text">The text.</param>
    /// <param name="type">The type, when the text is one.</param>
    /// <returns><see langword="true"/> when the text is a type.</returns>
    public static bool TryParseHex(string? text, out long type)
    {
        type = 0;

        if (string.IsNullOrEmpty(text) || text.Length > 16
            || !ulong.TryParse(text, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out var value))
        {
            return false;
        }

        type = unchecked((long)value);

        return true;
    }
}
