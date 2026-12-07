using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;

namespace Veyra.Storage.Logs;

/// <summary>
/// The words of a condition's text terms, split by the database once per request, and the part of the window a
/// statement reads, so each word is looked up by its keys in the index of words by hour (ADR 0016).
/// </summary>
/// <param name="Lexemes">
/// Each text term's value and its words, as <c>to_tsvector('simple', …)</c> splits them.
/// </param>
/// <param name="From">The start of the part of the window, inclusive.</param>
/// <param name="To">The end of the part of the window, exclusive.</param>
internal sealed record LogConditionWords(
    IReadOnlyDictionary<string, IReadOnlyList<string>> Lexemes,
    DateTimeOffset From,
    DateTimeOffset To)
{
    /// <summary>
    /// Splits the words of a query's condition, when it has text terms; one round trip for all of them.
    /// </summary>
    /// <param name="dataSource">The PostgreSQL connection pool; its parser splits the words.</param>
    /// <param name="query">The query; its window is the first part.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The words, or <see langword="null"/> when the condition has no words to look up.</returns>
    public static async Task<LogConditionWords?> SplitAsync(
        NpgsqlDataSource dataSource,
        LogQuery query,
        CancellationToken cancellationToken)
    {
        if (query.Condition is not { } condition || LogConditionSql.Texts(condition) is not { Count: > 0 } texts)
        {
            return null;
        }

        await using var command = dataSource.CreateCommand(
            "SELECT given.text, tsvector_to_array(to_tsvector('simple', given.text)) "
            + "FROM unnest($1::text[]) AS given (text)");
        command.Parameters.AddWithValue(texts.ToArray());

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var lexemes = new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);

        while (await reader.ReadAsync(cancellationToken))
        {
            lexemes[reader.GetString(0)] = reader.GetFieldValue<string[]>(1);
        }

        return new LogConditionWords(lexemes, query.From, query.To);
    }

    /// <summary>
    /// The SQL of the one hour a statement reads at a time, such as <c>to_timestamp(hour.h * 3600)</c> in the walk of
    /// <see cref="LogStore.CreateWordSearchCommand"/>; <see langword="null"/> when it reads the whole part.
    /// </summary>
    /// <remarks>
    /// With it, a text term looks up only that hour's keys, as the walk's own words do, instead of the keys of every
    /// hour of the part.
    /// </remarks>
    public string? Hour { get; init; }

    /// <summary>The same words for another part of the window.</summary>
    /// <param name="from">The start of the part, inclusive.</param>
    /// <param name="to">The end of the part, exclusive.</param>
    /// <returns>The words with the part.</returns>
    public LogConditionWords Within(DateTimeOffset from, DateTimeOffset to) => this with { From = from, To = to };
}
