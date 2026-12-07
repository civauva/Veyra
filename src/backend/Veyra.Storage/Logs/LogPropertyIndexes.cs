using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// The indexes of indexed properties (ADR 0060, section 4): their names, their definitions, and the expression a query
/// writes so PostgreSQL matches it to them. The index and the query share the expression, so they cannot drift apart.
/// </summary>
/// <remarks>
/// A text property is indexed with the "C" collation rather than <c>text_pattern_ops</c>: it serves prefixes the same
/// way, and also the comparisons, which compare by characters, as the matcher does. It indexes only the first
/// <see cref="IndexedLength"/> characters of a value: a btree entry may hold about a third of a page, and a longer
/// value, such as a stack trace, would fail the write of its whole batch. A query finds the start through the index
/// and then checks the whole value, so a long value is still found exactly.
/// </remarks>
internal static partial class LogPropertyIndexes
{
    /// <summary>
    /// How many characters of a text property's values its index holds: at four bytes a character at most, far below
    /// what a btree entry may hold.
    /// </summary>
    public const int IndexedLength = 200;

    // The shape of the indexes, in their names' hash: a change to the expression gives the indexes new names, so the
    // background step drops the old ones and builds the new.
    private const string _shape = "start200";

    /// <summary>The name of a property's index on one day's partition.</summary>
    /// <param name="day">The day.</param>
    /// <param name="name">The property.</param>
    /// <param name="kind">How it is indexed; another kind is another index.</param>
    /// <returns>
    /// <c>log_record_YYYYMMDD_prop_</c> and ten characters of a hash of the property, since a key may be longer than an
    /// index name.
    /// </returns>
    public static string IndexName(DateOnly day, string name, LogPropertyKind kind) =>
        $"log_record_{day.ToString("yyyyMMdd", CultureInfo.InvariantCulture)}_prop_{Hash(name, kind)}";

    /// <summary>The hash a property's indexes are named by.</summary>
    /// <param name="name">The property.</param>
    /// <param name="kind">How it is indexed.</param>
    /// <returns>Ten lowercase hexadecimal characters.</returns>
    public static string Hash(string name, LogPropertyKind kind)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes($"{kind}:{name}:{_shape}"));

        return Convert.ToHexStringLower(bytes, 0, 5);
    }

    /// <summary>Reads the day and hash from the name of a property's index.</summary>
    /// <param name="index">The index's name, as the catalog gives it.</param>
    /// <param name="day">The day of its partition.</param>
    /// <param name="hash">The hash of its property.</param>
    /// <returns><see langword="false"/> for any other index.</returns>
    public static bool TryRead(string index, out DateOnly day, out string hash)
    {
        var match = Name().Match(index);
        day = default;
        hash = string.Empty;

        if (!match.Success
            || !DateOnly.TryParseExact(
                match.Groups[1].Value,
                "yyyyMMdd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out day))
        {
            return false;
        }

        hash = match.Groups[2].Value;

        return true;
    }

    /// <summary>Reads the day from the name of a partition of <c>storage.log_record</c>.</summary>
    /// <param name="partition">The partition's name.</param>
    /// <param name="day">Its day.</param>
    /// <returns><see langword="false"/> for the default partition.</returns>
    public static bool TryReadDay(string partition, out DateOnly day)
    {
        day = default;

        return partition.StartsWith("log_record_", StringComparison.Ordinal)
            && partition.Length == "log_record_".Length + 8
            && DateOnly.TryParseExact(
                partition[^8..],
                "yyyyMMdd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out day);
    }

    /// <summary>The statement that builds a property's index on one day without blocking writes.</summary>
    /// <param name="day">The day.</param>
    /// <param name="name">The property, valid by <see cref="LogPropertyNames.IsValid"/>.</param>
    /// <param name="kind">How it is indexed.</param>
    /// <returns>The statement.</returns>
    public static string Create(DateOnly day, string name, LogPropertyKind kind)
    {
        var partition = "log_record_" + day.ToString("yyyyMMdd", CultureInfo.InvariantCulture);

        return $"CREATE INDEX CONCURRENTLY IF NOT EXISTS {IndexName(day, name, kind)} "
            + $"ON storage.{partition} ({Expression(name, kind)}, timestamp)";
    }

    /// <summary>
    /// The expression a property is indexed on, which a query must write the same way to use the index. For a text
    /// property it is the start of the value; <see cref="Whole"/> is the value the query checks after it.
    /// </summary>
    /// <param name="name">The property, valid by <see cref="LogPropertyNames.IsValid"/>.</param>
    /// <param name="kind">How it is indexed.</param>
    /// <returns>The SQL expression.</returns>
    public static string Expression(string name, LogPropertyKind kind)
    {
        // Valid names hold no quote; doubling one anyway keeps the literal a literal.
        var key = "'" + name.Replace("'", "''", StringComparison.Ordinal) + "'";

        return kind == LogPropertyKind.Number
            ? $"storage.as_number(attributes ->> {key})"
            : $"(substr(attributes ->> {key}, 1, {IndexedLength}) COLLATE \"C\")";
    }

    /// <summary>A text property's whole value, compared by characters, which a query checks after the index.</summary>
    /// <param name="name">The property, valid by <see cref="LogPropertyNames.IsValid"/>.</param>
    /// <returns>The SQL expression.</returns>
    public static string Whole(string name) =>
        "((attributes ->> '" + name.Replace("'", "''", StringComparison.Ordinal) + "') COLLATE \"C\")";

    /// <summary>The start of a value as a text property's index holds it.</summary>
    /// <param name="value">The value.</param>
    /// <returns>
    /// Its first <see cref="IndexedLength"/> characters, counted as PostgreSQL counts them: a character outside the
    /// Basic Multilingual Plane is one, not two.
    /// </returns>
    public static string Start(string value)
    {
        ArgumentNullException.ThrowIfNull(value);

        var end = 0;
        var count = 0;

        foreach (var rune in value.EnumerateRunes())
        {
            if (count == IndexedLength)
            {
                return value[..end];
            }

            end += rune.Utf16SequenceLength;
            count++;
        }

        return value;
    }

    [GeneratedRegex(@"^log_record_(\d{8})_prop_([0-9a-f]{10})$", RegexOptions.CultureInvariant)]
    private static partial Regex Name();
}
