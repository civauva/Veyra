using Veyra.Core.Telemetry;

namespace Veyra.Core.LogQueries;

/// <summary>
/// A parsed log query compiled once into a test of one record in memory (ADR 0060), with the meaning the stored search
/// gives it. Live uses it, and the alert and drop rules will, so a query means the same in all of them.
/// </summary>
/// <remarks>
/// Compiling builds the whole test up front; testing a record then allocates nothing but the record's words, which are
/// split once and only when a term reads the message. A record without what a term tests, such as an attribute it
/// lacks, does not match the term, and so matches its <c>NOT</c>.
/// </remarks>
public sealed class LogQueryMatcher
{
    private static readonly IReadOnlySet<string> _noWords = new HashSet<string>(StringComparer.Ordinal);

    private readonly Test _test;

    private LogQueryMatcher(Test test, bool needsWords)
    {
        _test = test;
        NeedsWords = needsWords;
    }

    // One compiled test: the record, and its words when the query reads the message.
    private delegate bool Test(LogRecord record, IReadOnlySet<string> words);

    /// <summary>
    /// Whether matching reads the words of a record's message, so a caller can split them once for many.
    /// </summary>
    public bool NeedsWords { get; }

    /// <summary>Compiles a query's tree.</summary>
    /// <param name="root">The tree, from <see cref="LogQueryParser.Parse"/>.</param>
    /// <returns>The matcher.</returns>
    public static LogQueryMatcher Compile(LogQueryNode root)
    {
        ArgumentNullException.ThrowIfNull(root);

        var needsWords = false;
        var test = Build(root, ref needsWords);

        return new LogQueryMatcher(test, needsWords);
    }

    /// <summary>Whether a record matches.</summary>
    /// <param name="record">The record.</param>
    /// <param name="words">
    /// The words of its message, from <see cref="MessageWords.Of"/>; split here when needed and not given.
    /// </param>
    /// <returns><see langword="true"/> when it matches.</returns>
    public bool Matches(LogRecord record, IReadOnlySet<string>? words = null)
    {
        ArgumentNullException.ThrowIfNull(record);

        return _test(record, words ?? (NeedsWords ? MessageWords.Of(record.Body) : _noWords));
    }

    private static Test Build(LogQueryNode node, ref bool needsWords)
    {
        switch (node)
        {
            case LogQueryAnd and:
                var all = BuildAll(and.Operands, ref needsWords);

                return (record, words) =>
                {
                    foreach (var operand in all)
                    {
                        if (!operand(record, words))
                        {
                            return false;
                        }
                    }

                    return true;
                };

            case LogQueryOr or:
                var any = BuildAll(or.Operands, ref needsWords);

                return (record, words) =>
                {
                    foreach (var operand in any)
                    {
                        if (operand(record, words))
                        {
                            return true;
                        }
                    }

                    return false;
                };

            case LogQueryNot not:
                var inner = Build(not.Operand, ref needsWords);

                return (record, words) => !inner(record, words);

            case LogQueryTerm term:
                return BuildTerm(term, ref needsWords);

            default:
                throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query.");
        }
    }

    private static Test[] BuildAll(IReadOnlyList<LogQueryNode> operands, ref bool needsWords)
    {
        var tests = new Test[operands.Count];

        for (var index = 0; index < tests.Length; index++)
        {
            tests[index] = Build(operands[index], ref needsWords);
        }

        return tests;
    }

    private static Test BuildTerm(LogQueryTerm term, ref bool needsWords)
    {
        switch (term.Field)
        {
            case LogQueryField.Text:
                needsWords = true;

                return BuildText(term);

            case LogQueryField.Service:
                return Field(term, static record => record.ServiceName);

            case LogQueryField.Environment:
                return Field(term, static record => record.Environment);

            case LogQueryField.Host:
                return Field(term, static record => record.HostName);

            case LogQueryField.Level:
                return BuildLevel(term);

            case LogQueryField.Trace:
                return Field(Lower(term), static record => record.TraceId);

            case LogQueryField.Span:
                return Field(Lower(term), static record => record.SpanId);

            case LogQueryField.Stack:
                var phrase = term.Value;
                Test stack = (record, _) =>
                    record.Attributes.TryGetValue("exception.stacktrace", out var trace)
                    && trace.Contains(phrase, StringComparison.OrdinalIgnoreCase);

                return term.Op == LogQueryTerm.IsNot ? (record, words) => !stack(record, words) : stack;

            case LogQueryField.Attribute:
                return BuildAttribute(term);

            case LogQueryField.Type:
                return BuildType(term);

            default:
                throw new ArgumentOutOfRangeException(nameof(term), term.Field, "Unknown field of a log query.");
        }
    }

    // A word must be among the message's words; a phrase needs its words and its text; a wildcard matches any one word.
    private static Test BuildText(LogQueryTerm term)
    {
        if (term.Wildcard)
        {
            var pattern = term.Value.ToLowerInvariant();

            return (_, words) =>
            {
                foreach (var word in words)
                {
                    if (LogQueryPattern.IsMatch(pattern, word))
                    {
                        return true;
                    }
                }

                return false;
            };
        }

        // A text without words matches nothing, as plainto_tsquery makes the stored search do.
        var wanted = MessageWords.Of(term.Value).ToArray();
        var text = term.Value;
        var phrase = text.Any(char.IsWhiteSpace);

        return (record, words) =>
        {
            if (wanted.Length == 0)
            {
                return false;
            }

            foreach (var word in wanted)
            {
                if (!words.Contains(word))
                {
                    return false;
                }
            }

            return !phrase || record.Body.Contains(text, StringComparison.OrdinalIgnoreCase);
        };
    }

    // service, env, host, trace, and span: equal, a wildcard, not equal, or one of a list.
    private static Test Field(LogQueryTerm term, Func<LogRecord, string?> read)
    {
        if (term.Values is { } values)
        {
            var set = values.ToHashSet(StringComparer.Ordinal);

            return (record, _) => read(record) is { } value && set.Contains(value);
        }

        var wanted = term.Value;
        Test equal = term.Wildcard
            ? (record, _) => read(record) is { } value && LogQueryPattern.IsMatch(wanted, value)
            : (record, _) => string.Equals(read(record), wanted, StringComparison.Ordinal);

        return term.Op == LogQueryTerm.IsNot ? (record, words) => !equal(record, words) : equal;
    }

    // A type is compared as a number; a value that is not a type matches no line, and so wildcards never match.
    private static Test BuildType(LogQueryTerm term)
    {
        var types = (term.Values ?? [term.Value])
            .Select(value => LogTemplate.TryParseHex(value, out var type) && !term.Wildcard ? type : (long?)null)
            .OfType<long>()
            .ToHashSet();
        Test equal = (record, _) => record.Template is { } template && types.Contains(template.Type);

        return term.Op == LogQueryTerm.IsNot ? (record, words) => !equal(record, words) : equal;
    }

    // Trace and span IDs are stored in lower case, so the query's values are compared in lower case too.
    private static LogQueryTerm Lower(LogQueryTerm term) => term with
    {
        Value = term.Value.ToLowerInvariant(),
        Values = term.Values?.Select(value => value.ToLowerInvariant()).ToList(),
    };

    private static Test BuildLevel(LogQueryTerm term)
    {
        if (term.Values is { } values)
        {
            var levels = values.Select(Level).ToHashSet();

            return (record, _) => levels.Contains(record.Severity);
        }

        var level = Level(term.Value);

        return term.Op switch
        {
            LogQueryTerm.IsNot => (record, _) => record.Severity != level,
            LogQueryTerm.Above => (record, _) => record.Severity > level,
            LogQueryTerm.AtLeast => (record, _) => record.Severity >= level,
            LogQueryTerm.Below => (record, _) => record.Severity < level,
            LogQueryTerm.AtMost => (record, _) => record.Severity <= level,
            _ => (record, _) => record.Severity == level,
        };
    }

    private static LogSeverity Level(string name) =>
        LogLevelNames.TryParse(name, out var level)
            ? level
            : throw new ArgumentException($"{name} is not a level; the parser lets only levels through.", nameof(name));

    private static Test BuildAttribute(LogQueryTerm term)
    {
        var key = term.Key ?? throw new ArgumentException("An attribute term has its key.", nameof(term));

        switch (term.Op)
        {
            case LogQueryTerm.Has:
                return (record, _) => record.Attributes.ContainsKey(key);

            case LogQueryTerm.Above or LogQueryTerm.AtLeast or LogQueryTerm.Below or LogQueryTerm.AtMost:
                return Compare(key, term.Op, term.Value);

            default:
                return Field(term, record => record.Attributes.TryGetValue(key, out var value) ? value : null);
        }
    }

    // A number compares as a number, with the attribute's value read as the database reads it; other text compares by
    // its characters, as the database's "C" collation does.
    private static Test Compare(string key, string op, string wanted)
    {
        Func<int, bool> holds = op switch
        {
            LogQueryTerm.Above => static order => order > 0,
            LogQueryTerm.AtLeast => static order => order >= 0,
            LogQueryTerm.Below => static order => order < 0,
            _ => static order => order <= 0,
        };

        if (LogQueryNumbers.TryParse(wanted, out var number))
        {
            return (record, _) =>
                record.Attributes.TryGetValue(key, out var value)
                && LogQueryNumbers.TryParse(value, out var actual)
                && holds(actual.CompareTo(number));
        }

        return (record, _) =>
            record.Attributes.TryGetValue(key, out var value)
            && holds(Math.Sign(string.CompareOrdinal(value, wanted)));
    }
}
