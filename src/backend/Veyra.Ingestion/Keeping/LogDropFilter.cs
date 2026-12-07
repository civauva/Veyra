using Veyra.Core.LogKeeping;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;

namespace Veyra.Ingestion.Keeping;

/// <summary>
/// The drop rules that are on, compiled once when they change (ADR 0060 section 7), so testing a line costs a few
/// comparisons and no SQL. A rule whose query no longer parses, as after a change of the grammar, drops nothing.
/// </summary>
internal sealed class LogDropFilter
{
    private readonly (Guid Id, LogQueryMatcher Matcher)[] _rules;

    private LogDropFilter((Guid Id, LogQueryMatcher Matcher)[] rules)
    {
        _rules = rules;
    }

    /// <summary>The filter without rules, which drops nothing.</summary>
    public static LogDropFilter None { get; } = new([]);

    /// <summary>Whether the filter has no rule that is on.</summary>
    public bool IsEmpty => _rules.Length == 0;

    /// <summary>Compiles the rules that are on, in order.</summary>
    /// <param name="rules">The rules.</param>
    /// <returns>The filter.</returns>
    public static LogDropFilter Compile(IEnumerable<LogDropRule> rules)
    {
        ArgumentNullException.ThrowIfNull(rules);

        var compiled = new List<(Guid, LogQueryMatcher)>();

        foreach (var rule in rules.Where(rule => rule.Enabled))
        {
            if (LogKeepingRules.Condition(rule.Query) is { } condition)
            {
                compiled.Add((rule.Id, LogQueryMatcher.Compile(condition)));
            }
        }

        return new LogDropFilter([.. compiled]);
    }

    /// <summary>The first rule that drops the line, or null when none does.</summary>
    /// <param name="record">The line.</param>
    /// <returns>The rule's ID.</returns>
    public Guid? Match(LogRecord record)
    {
        // The message's words are split once for every rule that reads them.
        IReadOnlySet<string>? words = null;

        foreach (var (id, matcher) in _rules)
        {
            if (matcher.NeedsWords)
            {
                words ??= MessageWords.Of(record.Body);
            }

            if (matcher.Matches(record, words))
            {
                return id;
            }
        }

        return null;
    }
}
