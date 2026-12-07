using System.Globalization;
using System.Text;
using Veyra.Core.Telemetry;

namespace Veyra.Core.LogQueries;

/// <summary>
/// Parses the query of the log bar (ADR 0024, ADR 0060) into a tree of <c>AND</c>, <c>OR</c>, and <c>NOT</c> over
/// terms. The server alone parses it, and every module parses it here, so search, Live, and the rules read a query
/// alike.
/// </summary>
/// <remarks>
/// <para>
/// A term is a word, a "quoted phrase", <c>field op value</c>, <c>field in [a, b]</c>, or <c>has:property</c>. A space
/// between terms is <c>AND</c>. <c>NOT</c> (or <c>-</c>) binds tightest, then <c>AND</c>, then <c>OR</c>; brackets
/// override them. Keywords are upper case only, so <c>and</c>, <c>or</c>, and <c>not</c> stay words to search for.
/// </para>
/// <para>
/// A closing bracket ends a word only inside brackets, so a word such as <c>Charge(card)</c> reads as before. An
/// unquoted <c>*</c> in a value is a wildcard; inside quotes it is a star.
/// </para>
/// </remarks>
public static class LogQueryParser
{
    /// <summary>The longest query, in characters; a saved view holds at most as much.</summary>
    public const int MaxLength = 2_000;

    /// <summary>The most terms a query has.</summary>
    public const int MaxTerms = 64;

    /// <summary>How deep brackets may nest.</summary>
    public const int MaxDepth = 8;

    /// <summary>
    /// The version of the grammar, stored with every saved query so a later grammar can tell which it was written for.
    /// </summary>
    public const int GrammarVersion = 2;

    /// <summary>Parses a query into its tree and terms, or finds its first problem.</summary>
    /// <param name="text">The query; <see langword="null"/> or blank has no terms.</param>
    /// <returns>The parse.</returns>
    public static LogQueryParse Parse(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return LogQueryParse.Empty;
        }

        if (text.Length > MaxLength)
        {
            return LogQueryParse.Failed(new LogQueryError(
                MaxLength,
                $"at most {MaxLength} characters",
                $"A query has at most {MaxLength.ToString("N0", CultureInfo.InvariantCulture)} characters."));
        }

        try
        {
            var (root, stage) = new Reader(text).Read();
            var terms = new List<LogQueryTerm>();
            var annotated = root is null ? null : Annotate(root, negated: false, alternative: false, terms);

            return new LogQueryParse(annotated, terms, null, stage);
        }
        catch (QueryException problem)
        {
            return LogQueryParse.Failed(problem.Error);
        }
    }

    // Marks each term with the NOTs and ORs above it, and lists the terms in the order written.
    private static LogQueryNode Annotate(LogQueryNode node, bool negated, bool alternative, List<LogQueryTerm> terms) =>
        node switch
        {
            LogQueryTerm term => Mark(term, negated, alternative, terms),
            LogQueryNot not => not with { Operand = Annotate(not.Operand, !negated, alternative, terms) },
            LogQueryAnd and => and with
            {
                Operands = [.. and.Operands.Select(operand => Annotate(operand, negated, alternative, terms))],
            },
            LogQueryOr or => or with
            {
                Operands = [.. or.Operands.Select(operand => Annotate(operand, negated, true, terms))],
            },
            _ => throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query."),
        };

    private static LogQueryTerm Mark(LogQueryTerm term, bool negated, bool alternative, List<LogQueryTerm> terms)
    {
        var marked = term with { Negated = negated, Alternative = alternative };
        terms.Add(marked);

        return marked;
    }

    /// <summary>Ends the parse at the first problem; caught in <see cref="Parse"/>.</summary>
    /// <param name="error">The problem.</param>
    private sealed class QueryException(LogQueryError error) : Exception(error.Message)
    {
        public LogQueryError Error { get; } = error;
    }

    /// <summary>Reads one query from start to end, by recursive descent. It is used once.</summary>
    /// <param name="text">The query.</param>
    private sealed class Reader(string text)
    {
        private const string _and = "AND";
        private const string _or = "OR";
        private const string _not = "NOT";

        private int _position;
        private int _depth;
        private int _terms;

        public (LogQueryNode? Root, LogQueryStage? Stage) Read()
        {
            SkipSpaces();

            // A query may count every line, with no terms before its stage: "| count by service".
            var root = _position < text.Length && text[_position] == '|' ? null : ReadOr();
            SkipSpaces();
            LogQueryStage? stage = null;

            if (_position < text.Length && text[_position] == '|')
            {
                stage = ReadStage();
                SkipSpaces();

                if (_position < text.Length)
                {
                    throw Problem(
                        _position,
                        "the end of the query",
                        "A query counts once, at its end; remove what follows the count.");
                }
            }

            // Only a closing bracket outside brackets can be left over; it cannot start a term.
            if (_position < text.Length)
            {
                throw Problem(_position, "a term", "Expected a term; this closing bracket has no opening one.");
            }

            return (root, stage);
        }

        private LogQueryNode ReadOr()
        {
            var operands = new List<LogQueryNode> { ReadAnd() };

            while (true)
            {
                SkipSpaces();

                if (!IsKeyword(_or))
                {
                    break;
                }

                _position += _or.Length;
                SkipSpaces();
                operands.Add(ReadAnd());
            }

            return operands.Count == 1
                ? operands[0]
                : new LogQueryOr(operands, operands[0].Start, operands[^1].End);
        }

        private LogQueryNode ReadAnd()
        {
            var operands = new List<LogQueryNode> { ReadUnary() };

            while (true)
            {
                SkipSpaces();

                if (_position == text.Length
                    || IsKeyword(_or)
                    || (text[_position] == ')' && _depth > 0)
                    || (text[_position] == '|' && _depth == 0))
                {
                    break;
                }

                if (IsKeyword(_and))
                {
                    _position += _and.Length;
                    SkipSpaces();

                    if (_position == text.Length)
                    {
                        throw Problem(_position, "a term", "Expected a term after AND.");
                    }

                    if (IsKeyword(_and))
                    {
                        throw Problem(_position, "a term", "Expected a term between the two ANDs.");
                    }
                }

                operands.Add(ReadUnary());
            }

            return operands.Count == 1
                ? operands[0]
                : new LogQueryAnd(operands, operands[0].Start, operands[^1].End);
        }

        private LogQueryNode ReadUnary()
        {
            if (_position == text.Length)
            {
                throw Problem(_position, "a term", "Expected a term.");
            }

            if (IsKeyword(_and) || IsKeyword(_or))
            {
                var keyword = IsKeyword(_and) ? _and : _or;

                throw Problem(_position, "a term", $"Expected a term before {keyword}.");
            }

            var start = _position;

            if (IsKeyword(_not) || (text[_position] == '-' && !EndsWord(_position + 1)))
            {
                _position += text[_position] == '-' ? 1 : _not.Length;
                SkipSpaces();

                if (_position == text.Length)
                {
                    throw Problem(_position, "a term", "Expected a term after NOT.");
                }

                var operand = ReadUnary();

                return new LogQueryNot(operand, start, operand.End);
            }

            if (text[_position] == '-')
            {
                throw Problem(_position + 1, "a term", "Expected a term right after -, such as -service:health.");
            }

            return ReadPrimary();
        }

        private LogQueryNode ReadPrimary()
        {
            var start = _position;

            switch (text[start])
            {
                case '(':
                    return ReadGroup();

                case ')':
                    throw Problem(start, "a term", "Expected a term before the closing bracket.");

                case '|':
                    throw Problem(
                        start,
                        "a term",
                        "A count goes at the end of the query, outside brackets: deadlock | count by service.");

                case '"':
                    var phrase = ReadQuoted();
                    AfterValue();

                    return AddTerm(new LogQueryTerm(LogQueryField.Text, null, phrase, start, _position));

                default:
                    return ReadTerm();
            }
        }

        private LogQueryNode ReadGroup()
        {
            var start = _position;

            if (_depth == MaxDepth)
            {
                throw Problem(
                    start,
                    "fewer brackets",
                    $"Brackets nest at most {MaxDepth.ToString(CultureInfo.InvariantCulture)} deep.");
            }

            _depth++;
            _position++;
            SkipSpaces();

            var inner = ReadOr();
            SkipSpaces();

            if (_position == text.Length || text[_position] != ')')
            {
                throw Problem(_position, "a closing bracket", "Expected a closing bracket.");
            }

            _position++;
            _depth--;

            // A bracketed AND, OR, or NOT spans its brackets, so the bar can mark the whole group; a term keeps its
            // own place.
            return inner switch
            {
                LogQueryAnd and => and with { Start = start, End = _position },
                LogQueryOr or => or with { Start = start, End = _position },
                LogQueryNot not => not with { Start = start, End = _position },
                _ => inner,
            };
        }

        private LogQueryTerm ReadTerm()
        {
            var start = _position;
            var nameEnd = start;

            while (nameEnd < text.Length && !EndsName(nameEnd))
            {
                nameEnd++;
            }

            var name = text[start..nameEnd];
            _position = nameEnd;

            if (EndsWord(nameEnd))
            {
                return TryReadList(name, start)
                    ?? AddTerm(
                        new LogQueryTerm(LogQueryField.Text, null, name, start, nameEnd)
                        {
                            Wildcard = name.Contains('*', StringComparison.Ordinal),
                        });
            }

            if (text[nameEnd] == '"')
            {
                throw Problem(nameEnd, "a space", "Expected a space before the quote.");
            }

            var (op, written) = OperatorAt(nameEnd);

            if (name.Length == 0)
            {
                throw Problem(start, "a field name", $"Expected a field name before {written}.");
            }

            _position = nameEnd + written.Length;

            return ReadField(name, op, written, start, nameEnd);
        }

        private LogQueryTerm ReadField(string name, string op, string written, int start, int opStart)
        {
            var key = name.ToLowerInvariant();

            if (key == "time")
            {
                throw Problem(
                    start,
                    "a term without time",
                    "The time comes from the range at the top of the screen, not from the query.");
            }

            var field = FieldOf(key);
            var valueStart = _position;

            if (op is LogQueryTerm.Above or LogQueryTerm.AtLeast or LogQueryTerm.Below or LogQueryTerm.AtMost
                && field is not (LogQueryField.Level or LogQueryField.Attribute))
            {
                throw Problem(
                    opStart,
                    "level or a property",
                    $"Only level and properties compare with {written}. Write {name}:value for a {name}.");
            }

            if (EndsWord(valueStart))
            {
                throw key == "has"
                    ? Problem(
                        valueStart,
                        "a property",
                        "Expected a property's name after has:, such as has:CustomerId.")
                    : Problem(valueStart, "a value", $"Expected a value after {name}{written}.");
            }

            var quoted = text[valueStart] == '"';
            var value = quoted ? ReadQuotedValue() : ReadBareValue();
            var wildcard = !quoted && value.Contains('*', StringComparison.Ordinal);

            if (key == "has")
            {
                return ReadHas(value, op, valueStart, start);
            }

            CheckValue(field, value, wildcard, valueStart);

            return AddTerm(new LogQueryTerm(
                field,
                op,
                value,
                start,
                _position,
                field == LogQueryField.Attribute ? name : null)
            {
                Wildcard = wildcard,
            });
        }

        private LogQueryTerm ReadHas(string property, string op, int valueStart, int start)
        {
            if (op != LogQueryTerm.Is)
            {
                throw Problem(start + 3, ":", "Write has:property, such as has:CustomerId.");
            }

            if (FieldOf(property.ToLowerInvariant()) != LogQueryField.Attribute
                || property.Contains('*', StringComparison.Ordinal))
            {
                throw Problem(
                    valueStart,
                    "a property",
                    "has: takes a property's name, such as has:CustomerId; "
                    + "services, hosts, and levels are always there.");
            }

            return AddTerm(
                new LogQueryTerm(LogQueryField.Attribute, LogQueryTerm.Has, property, start, _position, property));
        }

        // name in [a, b]: only when [ follows, so "error in payment" stays three words.
        private LogQueryTerm? TryReadList(string name, int start)
        {
            var after = _position;

            while (after < text.Length && char.IsWhiteSpace(text[after]))
            {
                after++;
            }

            if (name.Length == 0
                || after == _position
                || string.CompareOrdinal(text, after, "in", 0, 2) != 0
                || after + 2 >= text.Length
                || !char.IsWhiteSpace(text[after + 2]))
            {
                return null;
            }

            var open = after + 2;

            while (open < text.Length && char.IsWhiteSpace(text[open]))
            {
                open++;
            }

            if (open == text.Length || text[open] != '[')
            {
                return null;
            }

            var key = name.ToLowerInvariant();

            if (key is "time" or "has" || name.Contains('*', StringComparison.Ordinal))
            {
                throw Problem(start, "a field name", $"{name} cannot list values with in.");
            }

            var field = FieldOf(key);
            var values = new List<string>();
            _position = open + 1;

            while (true)
            {
                SkipSpaces();

                if (_position == text.Length)
                {
                    throw Problem(_position, "]", "Expected ] to close the list.");
                }

                if (text[_position] == ']')
                {
                    if (values.Count == 0)
                    {
                        throw Problem(_position, "a value", "Expected a value in the list.");
                    }

                    _position++;

                    break;
                }

                var valueStart = _position;
                var value = text[_position] == '"' ? ReadQuoted() : ReadListValue();

                if (value.Length == 0)
                {
                    throw Problem(valueStart, "a value", "Expected a value in the list.");
                }

                CheckValue(field, value, wildcard: false, valueStart);
                values.Add(value);
                SkipSpaces();

                if (_position < text.Length && text[_position] == ',')
                {
                    _position++;
                }
            }

            return AddTerm(new LogQueryTerm(
                field,
                LogQueryTerm.In,
                string.Join(',', values),
                start,
                _position,
                field == LogQueryField.Attribute ? name : null)
            {
                Values = values,
            });
        }

        private static void CheckValue(LogQueryField field, string value, bool wildcard, int valueStart)
        {
            if (field == LogQueryField.Level && !LogLevelNames.TryParse(value, out _))
            {
                throw Problem(
                    valueStart,
                    "a level",
                    "Expected a level: trace, debug, information, warning, error, or fatal.");
            }

            if (wildcard && field is LogQueryField.Trace or LogQueryField.Span or LogQueryField.Stack)
            {
                throw Problem(
                    valueStart,
                    "a value without *",
                    "Wildcards work on words, services, environments, hosts, and properties.");
            }

            if (field == LogQueryField.Type && (wildcard || !LogTemplate.TryParseHex(value, out _)))
            {
                throw Problem(
                    valueStart,
                    "an event type",
                    "Expected an event type: 16 hexadecimal digits, as a line's template shows it.");
            }
        }

        // The stage after | (ADR 0060 section 1): count by one or two fields, a measure, or both, the measure last.
        private LogQueryStage ReadStage()
        {
            var start = _position;
            _position++;
            SkipSpaces();

            var fields = new List<LogQueryStageField>();
            LogQueryMeasure? measure = null;
            var wordStart = _position;
            var word = ReadStageWord();

            if (word.Equals("count", StringComparison.OrdinalIgnoreCase) && !IsMeasureAt(wordStart))
            {
                SkipSpaces();
                var byStart = _position;

                if (!ReadStageWord().Equals("by", StringComparison.OrdinalIgnoreCase))
                {
                    throw Problem(
                        byStart,
                        "by",
                        "Write count by and the fields to count by, such as count by service.");
                }

                while (true)
                {
                    SkipSpaces();

                    if (_position == text.Length)
                    {
                        throw Problem(_position, "a field", "Expected a field to count by, such as service or Tenant.");
                    }

                    if (IsMeasureAt(_position))
                    {
                        measure = ReadMeasure();

                        break;
                    }

                    if (fields.Count == LogQueryStage.MaxFields)
                    {
                        throw Problem(
                            _position,
                            "at most two fields",
                            "Count by at most two fields; a measure such as p95 of Elapsed may follow them.");
                    }

                    fields.Add(ReadGroupField());
                    SkipSpaces();

                    if (_position < text.Length && text[_position] == ',')
                    {
                        _position++;

                        continue;
                    }

                    break;
                }
            }
            else if (MeasureOf(word) is not null)
            {
                _position = wordStart;
                measure = ReadMeasure();
            }
            else
            {
                throw Problem(
                    wordStart,
                    "count by or a measure",
                    "After |, write count by and the fields, such as count by service, or a measure, such as p95 of "
                    + "Elapsed.");
            }

            var end = measure?.End ?? fields[^1].End;

            return new LogQueryStage(fields, measure, start, end);
        }

        // A measure is its word and "of": p95 of Elapsed. A property named like a measure is still a field.
        private bool IsMeasureAt(int index)
        {
            var end = index;

            while (end < text.Length && !EndsStageWord(end))
            {
                end++;
            }

            if (MeasureOf(text[index..end]) is null)
            {
                return false;
            }

            while (end < text.Length && char.IsWhiteSpace(text[end]))
            {
                end++;
            }

            return string.Compare(text, end, "of", 0, 2, StringComparison.OrdinalIgnoreCase) == 0
                && (end + 2 == text.Length || char.IsWhiteSpace(text[end + 2]));
        }

        private LogQueryMeasure ReadMeasure()
        {
            var start = _position;
            var kind = MeasureOf(ReadStageWord())!.Value;
            SkipSpaces();
            var ofStart = _position;

            if (!ReadStageWord().Equals("of", StringComparison.OrdinalIgnoreCase))
            {
                throw Problem(ofStart, "of", "Write the measure and the property, such as p95 of Elapsed.");
            }

            SkipSpaces();
            var fieldStart = _position;
            var name = ReadStageWord();

            if (name.Length == 0 || FieldOf(name.ToLowerInvariant()) != LogQueryField.Attribute)
            {
                throw Problem(
                    fieldStart,
                    "a property",
                    "A measure is of a numeric property, such as p95 of Elapsed.");
            }

            var field = new LogQueryStageField(LogQueryField.Attribute, name, fieldStart, _position);

            return new LogQueryMeasure(kind, field, start, _position);
        }

        private LogQueryStageField ReadGroupField()
        {
            var start = _position;
            var name = ReadStageWord();

            if (name.Length == 0)
            {
                throw Problem(start, "a field", "Expected a field to count by, such as service or Tenant.");
            }

            var field = FieldOf(name.ToLowerInvariant());

            if (field is LogQueryField.Trace or LogQueryField.Span or LogQueryField.Stack)
            {
                throw Problem(
                    start,
                    "a field to count by",
                    "Count by service, env, host, level, type, or a property such as Tenant.");
            }

            return new LogQueryStageField(field, name, start, _position);
        }

        private string ReadStageWord()
        {
            var start = _position;

            while (_position < text.Length && !EndsStageWord(_position))
            {
                _position++;
            }

            return text[start.._position];
        }

        // A stage's word ends at a space, a comma, or another |.
        private bool EndsStageWord(int index) => char.IsWhiteSpace(text[index]) || text[index] is ',' or '|';

        private static LogQueryMeasureKind? MeasureOf(string word) => word.ToLowerInvariant() switch
        {
            "count" => LogQueryMeasureKind.Count,
            "avg" => LogQueryMeasureKind.Avg,
            "min" => LogQueryMeasureKind.Min,
            "max" => LogQueryMeasureKind.Max,
            "p50" => LogQueryMeasureKind.P50,
            "p90" => LogQueryMeasureKind.P90,
            "p95" => LogQueryMeasureKind.P95,
            "p99" => LogQueryMeasureKind.P99,
            _ => null,
        };

        private static LogQueryField FieldOf(string key) => key switch
        {
            "service" => LogQueryField.Service,
            "env" or "environment" => LogQueryField.Environment,
            "host" => LogQueryField.Host,
            "level" => LogQueryField.Level,
            "trace" => LogQueryField.Trace,
            "span" => LogQueryField.Span,
            "stack" => LogQueryField.Stack,
            "type" => LogQueryField.Type,
            _ => LogQueryField.Attribute,
        };

        // The operator at a name's end, as it is read and as it was written: = reads as :.
        private (string Op, string Written) OperatorAt(int index)
        {
            var next = index + 1 < text.Length ? text[index + 1] : '\0';

            return (text[index], next) switch
            {
                ('!', '=') => (LogQueryTerm.IsNot, "!="),
                ('>', '=') => (LogQueryTerm.AtLeast, ">="),
                ('<', '=') => (LogQueryTerm.AtMost, "<="),
                ('>', _) => (LogQueryTerm.Above, ">"),
                ('<', _) => (LogQueryTerm.Below, "<"),
                ('=', _) => (LogQueryTerm.Is, "="),
                _ => (LogQueryTerm.Is, ":"),
            };
        }

        // A bare value runs to the next space, or to a closing bracket inside brackets. It may hold colons, as URLs do.
        private string ReadBareValue()
        {
            var start = _position;

            while (!EndsWord(_position))
            {
                if (text[_position] == '"')
                {
                    throw Problem(_position, "a space", "Expected a space before the quote.");
                }

                _position++;
            }

            return text[start.._position];
        }

        private string ReadListValue()
        {
            var start = _position;

            while (_position < text.Length
                && !char.IsWhiteSpace(text[_position])
                && text[_position] is not (',' or ']' or '"'))
            {
                _position++;
            }

            return text[start.._position];
        }

        private string ReadQuotedValue()
        {
            var value = ReadQuoted();
            AfterValue();

            return value;
        }

        // Inside quotes, \" is a quote and \\ a backslash; any other backslash is kept as written.
        private string ReadQuoted()
        {
            var builder = new StringBuilder();
            _position++;

            while (_position < text.Length)
            {
                var current = text[_position];

                if (current == '\\' && _position + 1 < text.Length && text[_position + 1] is '"' or '\\')
                {
                    builder.Append(text[_position + 1]);
                    _position += 2;

                    continue;
                }

                if (current == '"')
                {
                    if (string.IsNullOrWhiteSpace(builder.ToString()))
                    {
                        throw Problem(_position, "text between the quotes", "Expected text between the quotes.");
                    }

                    _position++;

                    return builder.ToString();
                }

                builder.Append(current);
                _position++;
            }

            throw Problem(text.Length, "a closing quote", "Expected a closing quote.");
        }

        private void AfterValue()
        {
            if (!EndsWord(_position))
            {
                throw Problem(_position, "a space", "Expected a space after the closing quote.");
            }
        }

        private LogQueryTerm AddTerm(LogQueryTerm term)
        {
            if (++_terms > MaxTerms)
            {
                throw Problem(
                    term.Start,
                    "fewer terms",
                    $"A query has at most {MaxTerms.ToString(CultureInfo.InvariantCulture)} terms.");
            }

            return term;
        }

        // A keyword stands alone: a space, a bracket, or the end follows it.
        private bool IsKeyword(string keyword) =>
            string.CompareOrdinal(text, _position, keyword, 0, keyword.Length) == 0
            && (_position + keyword.Length == text.Length
                || char.IsWhiteSpace(text[_position + keyword.Length])
                || text[_position + keyword.Length] is '(' or ')');

        // A word ends at a space, at the end, or at a closing bracket inside brackets.
        private bool EndsWord(int index) =>
            index >= text.Length || char.IsWhiteSpace(text[index]) || (text[index] == ')' && _depth > 0);

        // A name ends where a word does, at a quote, or at an operator.
        private bool EndsName(int index) =>
            EndsWord(index)
            || text[index] is ':' or '"' or '=' or '>' or '<'
            || (text[index] == '!' && index + 1 < text.Length && text[index + 1] == '=');

        private void SkipSpaces()
        {
            while (_position < text.Length && char.IsWhiteSpace(text[_position]))
            {
                _position++;
            }
        }

        private static QueryException Problem(int position, string expected, string message) =>
            new(new LogQueryError(position, expected, message));
    }
}
