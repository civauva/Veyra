using System.Globalization;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;

namespace Veyra.Storage.Logs;

/// <summary>
/// Compiles a log query's condition, its <c>OR</c>, <c>NOT</c>, comparisons, lists, <c>has:</c>, and wildcards
/// (ADR 0060), to parameterised SQL over <c>storage.log_record</c>, with the meaning
/// <see cref="LogQueryMatcher"/> gives it in memory. The agreement tests hold the two together.
/// </summary>
/// <remarks>
/// <para>
/// Every value is a parameter; only column names and operators this class chose are written into the SQL.
/// </para>
/// <para>
/// A missing value fails a term, and passes its <c>NOT</c>, as in memory: a term on a column that is NULL is NULL,
/// which a <c>WHERE</c> treats as false, and a <c>NOT</c> is written <c>IS NOT TRUE</c>, which turns NULL into true.
/// AND and OR of NULL then agree with AND and OR of false. The positive terms stay as they are, so the indexes can
/// serve them: equality through the btree and <c>jsonb_path_ops</c> indexes, words through the index of words by hour,
/// and <c>OR</c> as a <c>BitmapOr</c>.
/// </para>
/// </remarks>
internal static class LogConditionSql
{
    private const string _stackTrace = "exception.stacktrace";

    /// <summary>Appends <c>AND</c> and the condition.</summary>
    /// <param name="sql">The statement so far, ending inside a <c>WHERE</c>.</param>
    /// <param name="command">The command that receives the parameters.</param>
    /// <param name="condition">The condition.</param>
    /// <param name="words">
    /// The words of its text terms and the part of the window, from <see cref="LogConditionWords.SplitAsync"/>; without
    /// them, a word is matched by the words of each record, which is correct but reads every record.
    /// </param>
    /// <param name="indexed">
    /// The properties indexed on every day of the window (ADR 0060, section 4). Their terms are written as their
    /// indexes are defined, with the key in the SQL, so PostgreSQL can use the index; others keep the key a parameter.
    /// </param>
    public static void Append(
        StringBuilder sql,
        NpgsqlCommand command,
        LogQueryNode condition,
        LogConditionWords? words,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed = null)
    {
        ArgumentNullException.ThrowIfNull(sql);
        ArgumentNullException.ThrowIfNull(command);
        ArgumentNullException.ThrowIfNull(condition);

        sql.Append(" AND ");
        Write(sql, command, condition, words, indexed);
    }

    /// <summary>
    /// Whether the counts per minute and per hour hold everything the condition reads: service, environment, and
    /// level. The counts' columns have the names of the records' columns, so the same SQL reads either.
    /// </summary>
    /// <param name="condition">The condition.</param>
    /// <returns><see langword="true"/> when the counts can answer it.</returns>
    public static bool IsCountable(LogQueryNode condition) =>
        condition.Terms().All(term =>
            term.Field is LogQueryField.Service or LogQueryField.Environment or LogQueryField.Level);

    /// <summary>
    /// Whether the condition reads a record's message or attributes, so counting it reads many pages.
    /// </summary>
    /// <param name="condition">The condition.</param>
    /// <returns><see langword="true"/> for text, attribute, and stack terms.</returns>
    public static bool ReadsContent(LogQueryNode condition) =>
        condition.Terms().Any(term =>
            term.Field is LogQueryField.Text or LogQueryField.Attribute or LogQueryField.Stack);

    /// <summary>
    /// Whether a page of the condition is found hour by hour through the index of words by hour, as words are
    /// (ADR 0016): when every record its indexed part finds has one of its words. PostgreSQL would otherwise walk the
    /// time index and split every record's message into words, which for a rare word means most of the window.
    /// Attributes are not walked: testing one on a record is cheap, so walking the time index finds a page sooner than
    /// reading each hour whole.
    /// </summary>
    /// <param name="condition">The condition.</param>
    /// <returns><see langword="true"/> when the walk by hours serves it.</returns>
    public static bool WalksHours(LogQueryNode condition) =>
        LogQueryKinds.IndexedPart(condition) is { } indexed && HasWords(indexed);

    /// <summary>
    /// Splits a condition whose <c>OR</c> joins words with other terms, such as <c>declined OR service:orders</c>, into
    /// one condition per branch, each ANDed with the rest of the condition. Each branch is then searched the fastest
    /// way for it, words by the hour and the rest through their own indexes, and the pages are merged by time.
    /// </summary>
    /// <remarks>
    /// In one statement PostgreSQL cannot tell how rare the words of such an <c>OR</c> are, so it walks the time index
    /// and splits every record's message into words: seconds over a busy day. Only the condition's own <c>OR</c>, or
    /// one <c>OR</c> ANDed at its top, is split; at most 8 branches.
    /// </remarks>
    /// <param name="condition">The condition.</param>
    /// <returns>The branches, or <see langword="null"/> when one statement serves the condition well.</returns>
    public static IReadOnlyList<LogQueryNode>? Branches(LogQueryNode condition)
    {
        ArgumentNullException.ThrowIfNull(condition);

        var (or, rest) = condition switch
        {
            LogQueryOr root => (root, new List<LogQueryNode>()),
            LogQueryAnd top when top.Operands.OfType<LogQueryOr>().FirstOrDefault(MixesWords) is { } inner =>
                (inner, top.Operands.Where(operand => !ReferenceEquals(operand, inner)).ToList()),
            _ => ((LogQueryOr?)null, new List<LogQueryNode>()),
        };

        if (or is null || or.Operands.Count > 8 || !MixesWords(or))
        {
            return null;
        }

        return or.Operands
            .Select(branch => rest.Count == 0
                ? branch
                : new LogQueryAnd([.. rest, branch], condition.Start, condition.End))
            .ToList();
    }

    // An indexed OR some of whose branches are found by their words and some not.
    private static bool MixesWords(LogQueryOr or) =>
        LogQueryKinds.IndexedPart(or) is LogQueryOr indexed
        && indexed.Operands.Any(HasWords)
        && !indexed.Operands.All(HasWords);

    // Whether every record the part matches has one of its words, so the index of words by hour finds them all.
    private static bool HasWords(LogQueryNode node) => node switch
    {
        LogQueryTerm term => term.Field == LogQueryField.Text && !term.Wildcard,
        LogQueryAnd and => and.Operands.Any(HasWords),
        LogQueryOr or => or.Operands.All(HasWords),
        _ => false,
    };

    /// <summary>The values of the condition's text terms whose words are looked up: all but wildcards.</summary>
    /// <param name="condition">The condition.</param>
    /// <returns>The distinct values.</returns>
    public static IReadOnlyCollection<string> Texts(LogQueryNode condition) =>
        condition.Terms()
            .Where(term => term.Field == LogQueryField.Text && !term.Wildcard)
            .Select(term => term.Value)
            .ToHashSet(StringComparer.Ordinal);

    private static void Write(
        StringBuilder sql,
        NpgsqlCommand command,
        LogQueryNode node,
        LogConditionWords? words,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed)
    {
        switch (node)
        {
            case LogQueryAnd and:
                Join(sql, command, and.Operands, " AND ", words, indexed);
                break;

            case LogQueryOr or:
                Join(sql, command, or.Operands, " OR ", words, indexed);
                break;

            case LogQueryNot not:
                sql.Append("((");
                Write(sql, command, not.Operand, words, indexed);
                sql.Append(") IS NOT TRUE)");
                break;

            case LogQueryTerm { Op: LogQueryTerm.IsNot } term:
                sql.Append("((");
                WriteTerm(sql, command, term with { Op = LogQueryTerm.Is }, words, indexed);
                sql.Append(") IS NOT TRUE)");
                break;

            case LogQueryTerm term:
                WriteTerm(sql, command, term, words, indexed);
                break;

            default:
                throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query.");
        }
    }

    private static void Join(
        StringBuilder sql,
        NpgsqlCommand command,
        IReadOnlyList<LogQueryNode> operands,
        string separator,
        LogConditionWords? words,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed)
    {
        sql.Append('(');

        for (var index = 0; index < operands.Count; index++)
        {
            if (index > 0)
            {
                sql.Append(separator);
            }

            Write(sql, command, operands[index], words, indexed);
        }

        sql.Append(')');
    }

    private static void WriteTerm(
        StringBuilder sql,
        NpgsqlCommand command,
        LogQueryTerm term,
        LogConditionWords? words,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed)
    {
        switch (term.Field)
        {
            case LogQueryField.Text:
                WriteText(sql, command, term, words);
                break;

            case LogQueryField.Service:
                WriteColumn(sql, command, "service_name", term, lower: false);
                break;

            case LogQueryField.Environment:
                WriteColumn(sql, command, "environment", term, lower: false);
                break;

            case LogQueryField.Host:
                WriteColumn(sql, command, "host_name", term, lower: false);
                break;

            case LogQueryField.Trace:
                WriteColumn(sql, command, "trace_id", term, lower: true);
                break;

            case LogQueryField.Span:
                WriteColumn(sql, command, "span_id", term, lower: true);
                break;

            case LogQueryField.Level:
                WriteLevel(sql, command, term);
                break;

            case LogQueryField.Stack:
                // The jsonpath test finds the records with a stack trace through the jsonb_path_ops index; strpos then
                // looks for the text in it as plain text, as the plain stack filter does (ADR 0034).
                sql.Append(CultureInfo.InvariantCulture, $"(attributes @? '$.\"{_stackTrace}\"' AND ");
                sql.Append(CultureInfo.InvariantCulture, $"strpos(lower(attributes ->> '{_stackTrace}'), lower(");
                sql.Append(Parameter(command, term.Value)).Append(")) > 0)");
                break;

            case LogQueryField.Attribute:
                WriteAttribute(sql, command, term, indexed);
                break;

            case LogQueryField.Type:
                // The parser lets only types through, so each value reads (event_type, timestamp) (ADR 0060, section 6).
                sql.Append("event_type = ANY(")
                    .Append(Parameter(command, (term.Values ?? [term.Value]).Select(TypeOf).ToArray()))
                    .Append(')');
                break;

            default:
                throw new ArgumentOutOfRangeException(nameof(term), term.Field, "Unknown field of a log query.");
        }
    }

    // A word must be among the message's words, through the index of words by hour; a phrase also needs its text; a
    // wildcard matches any one word, so it is tested on each record's words.
    private static void WriteText(StringBuilder sql, NpgsqlCommand command, LogQueryTerm term, LogConditionWords? words)
    {
        if (term.Wildcard)
        {
            sql.Append(
                "EXISTS (SELECT 1 FROM unnest(tsvector_to_array(to_tsvector('simple', body))) AS word (w) "
                + "WHERE word.w LIKE ");
            sql.Append(Parameter(command, LogQueryPattern.ToLike(term.Value.ToLowerInvariant()))).Append(')');

            return;
        }

        sql.Append('(');

        if (words is not null && words.Lexemes.TryGetValue(term.Value, out var lexemes))
        {
            // A text without words matches nothing, as plainto_tsquery makes the plain search do.
            if (lexemes.Count == 0)
            {
                sql.Append("false");
            }
            else if (words.Hour is { } hour)
            {
                // One hour at a time: the term's keys in that hour are exactly its words with the hour.
                sql.Append("storage.log_terms(body, timestamp) @> storage.log_terms(");
                sql.Append(Parameter(command, term.Value)).Append(", ").Append(hour).Append(')');
            }

            for (var index = 0; words.Hour is null && index < lexemes.Count; index++)
            {
                if (index > 0)
                {
                    sql.Append(" AND ");
                }

                sql.Append("storage.log_terms(body, timestamp) && ");
                sql.Append(Parameter(command, LogWords.Keys(lexemes[index], words.From, words.To)));
            }
        }
        else
        {
            sql.Append("to_tsvector('simple', body) @@ plainto_tsquery('simple', ");
            sql.Append(Parameter(command, term.Value)).Append(')');
        }

        if (term.Value.Any(char.IsWhiteSpace))
        {
            // strpos takes the phrase as plain text, so no character in it has a meaning, as % and _ would in LIKE.
            sql.Append(" AND strpos(lower(body), lower(").Append(Parameter(command, term.Value)).Append(")) > 0");
        }

        sql.Append(')');
    }

    // service, env, host, trace, and span: one of a list, a wildcard, or equal. Trace and span IDs are stored in lower
    // case.
    private static void WriteColumn(
        StringBuilder sql,
        NpgsqlCommand command,
        string column,
        LogQueryTerm term,
        bool lower)
    {
        string Fold(string value) => lower ? value.ToLowerInvariant() : value;

        if (term.Values is { } values)
        {
            sql.Append(column).Append(" = ANY(").Append(Parameter(command, values.Select(Fold).ToArray())).Append(')');
        }
        else if (term.Wildcard)
        {
            sql.Append(column).Append(" LIKE ").Append(Parameter(command, LogQueryPattern.ToLike(Fold(term.Value))));
        }
        else
        {
            sql.Append(column).Append(" = ").Append(Parameter(command, Fold(term.Value)));
        }
    }

    private static void WriteLevel(StringBuilder sql, NpgsqlCommand command, LogQueryTerm term)
    {
        if (term.Values is { } values)
        {
            sql.Append("severity = ANY(").Append(Parameter(command, values.Select(Level).ToArray())).Append(')');

            return;
        }

        sql.Append("severity ").Append(Operator(term.Op)).Append(' ').Append(Parameter(command, Level(term.Value)));
    }

    private static void WriteAttribute(
        StringBuilder sql,
        NpgsqlCommand command,
        LogQueryTerm term,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed)
    {
        var key = term.Key ?? throw new ArgumentException("An attribute term has its key.", nameof(term));

        if (indexed is not null && LogQueryKinds.Serves(term, indexed))
        {
            WriteIndexed(sql, command, term, indexed[key]);

            return;
        }

        switch (term.Op)
        {
            case LogQueryTerm.Has:
                // jsonb_path_ops serves @?, not ?, so the key is written as a path.
                sql.Append("attributes @? ").Append(Parameter(command, Path(key))).Append("::jsonpath");
                break;

            case LogQueryTerm.Above or LogQueryTerm.AtLeast or LogQueryTerm.Below or LogQueryTerm.AtMost:
                // A number compares as a number, other text by its characters, as the matcher compares them.
                if (LogQueryNumbers.TryParse(term.Value, out var number))
                {
                    sql.Append("storage.as_number(attributes ->> ").Append(Parameter(command, key)).Append(") ");
                    sql.Append(Operator(term.Op)).Append(' ').Append(Parameter(command, number));
                }
                else
                {
                    sql.Append("(attributes ->> ").Append(Parameter(command, key)).Append(") COLLATE \"C\" ");
                    sql.Append(Operator(term.Op)).Append(' ').Append(Parameter(command, term.Value));
                }

                break;

            default:
                if (term.Values is { } values)
                {
                    // One containment per value, so each is an index lookup and together a BitmapOr.
                    sql.Append('(');
                    sql.AppendJoin(" OR ", values.Select(value => "attributes @> " + Pair(command, key, value)));
                    sql.Append(values.Count == 0 ? "false)" : ")");
                }
                else if (term.Wildcard)
                {
                    sql.Append("(attributes ->> ").Append(Parameter(command, key)).Append(") LIKE ");
                    sql.Append(Parameter(command, LogQueryPattern.ToLike(term.Value)));
                }
                else
                {
                    // Containment (@>) can use the jsonb_path_ops index.
                    sql.Append("attributes @> ").Append(Pair(command, key, term.Value));
                }

                break;
        }
    }

    // A term an indexed property's index serves, written on the index's own expression. The values are stored as text,
    // so comparing the text equals the containment and LIKE written otherwise.
    private static void WriteIndexed(StringBuilder sql, NpgsqlCommand command, LogQueryTerm term, LogPropertyKind kind)
    {
        var key = term.Key!;

        if (kind == LogPropertyKind.Number)
        {
            // Serves lets only a number through to a number index.
            var number = LogQueryNumbers.TryParse(term.Value, out var parsed)
                ? parsed
                : throw new ArgumentException("A number index compares numbers only.", nameof(term));
            sql.Append(LogPropertyIndexes.Expression(key, kind)).Append(' ');
            sql.Append(Operator(term.Op)).Append(' ').Append(Parameter(command, number));

            return;
        }

        // A text index holds the start of each value. The first half finds the starts through it; the second checks
        // the whole value. The second implies the first, so together they mean exactly the second, under NOT as well.
        var start = LogPropertyIndexes.Expression(key, kind);
        var whole = LogPropertyIndexes.Whole(key);
        sql.Append('(').Append(start).Append(' ');

        if (term.Values is { } values)
        {
            var starts = values.Select(LogPropertyIndexes.Start).Distinct(StringComparer.Ordinal).ToArray();
            sql.Append("= ANY(").Append(Parameter(command, starts)).Append(") AND ");
            sql.Append(whole).Append(" = ANY(").Append(Parameter(command, values.ToArray())).Append(')');
        }
        else if (term.Wildcard)
        {
            // Serves lets through only a pattern that does not start with *, so the part before its first * is a
            // prefix every match starts with.
            var prefix = term.Value[..term.Value.IndexOf('*', StringComparison.Ordinal)];
            sql.Append("LIKE ");
            sql.Append(Parameter(command, LogQueryPattern.ToLike(LogPropertyIndexes.Start(prefix) + "*")));
            sql.Append(" AND ").Append(whole).Append(" LIKE ");
            sql.Append(Parameter(command, LogQueryPattern.ToLike(term.Value)));
        }
        else
        {
            // A value above or below another has a start at or above, or at or below, the other's start.
            var bound = term.Op switch
            {
                LogQueryTerm.Above or LogQueryTerm.AtLeast => ">=",
                LogQueryTerm.Below or LogQueryTerm.AtMost => "<=",
                _ => "=",
            };
            sql.Append(bound).Append(' ').Append(Parameter(command, LogPropertyIndexes.Start(term.Value)));
            sql.Append(" AND ").Append(whole).Append(' ').Append(Operator(term.Op)).Append(' ');
            sql.Append(Parameter(command, term.Value));
        }

        sql.Append(')');
    }

    // The comparison operators; anything else is equality. Never a value from the query text.
    private static string Operator(string? op) => op switch
    {
        LogQueryTerm.Above => ">",
        LogQueryTerm.AtLeast => ">=",
        LogQueryTerm.Below => "<",
        LogQueryTerm.AtMost => "<=",
        _ => "=",
    };

    private static short Level(string name) =>
        LogLevelNames.TryParse(name, out var level)
            ? (short)level
            : throw new ArgumentException($"{name} is not a level; the parser lets only levels through.", nameof(name));

    // A jsonpath of one key, quoted, so any character of the key is part of the name.
    private static string Path(string key) =>
        "$.\""
        + key.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("\"", "\\\"", StringComparison.Ordinal)
        + "\"";

    private static string Pair(NpgsqlCommand command, string key, string value)
    {
        command.Parameters.AddWithValue(
            NpgsqlDbType.Jsonb,
            JsonSerializer.Serialize(new Dictionary<string, string>(StringComparer.Ordinal) { [key] = value }));

        return Placeholder(command);
    }

    // A value the parser refused never gets here; one that is not a type still matches nothing.
    private static long TypeOf(string value) => LogTemplate.TryParseHex(value, out var type) ? type : 0;

    private static string Parameter(NpgsqlCommand command, object value)
    {
        command.Parameters.AddWithValue(value);

        return Placeholder(command);
    }

    private static string Placeholder(NpgsqlCommand command) =>
        string.Create(CultureInfo.InvariantCulture, $"${command.Parameters.Count}");
}
