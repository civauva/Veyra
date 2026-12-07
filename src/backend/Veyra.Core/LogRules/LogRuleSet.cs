using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;

namespace Veyra.Core.LogRules;

/// <summary>
/// Log rules compiled once and matched against every line as it is written (ADR 0060 section 5), counting each rule's
/// matching lines per minute.
/// </summary>
/// <remarks>
/// A prefilter indexes the rules by the services and the lowest level their query requires of every line, so a line is
/// tested only against the rules that could match it. Testing a line allocates nothing unless a rule needs the
/// message's words, which are then split once for all rules.
/// </remarks>
public sealed class LogRuleSet
{
    private static readonly Compiled[] _none = [];

    private readonly Compiled[] _rules;

    private readonly Dictionary<string, Compiled[]> _byService;

    private readonly Compiled[] _anyService;

    /// <summary>
    /// Compiles the rules.
    /// </summary>
    /// <param name="rules">The rules, each with its parsed query.</param>
    public LogRuleSet(IReadOnlyList<LogRuleMatch> rules)
    {
        ArgumentNullException.ThrowIfNull(rules);

        Rules = rules;
        _rules = rules.Select((rule, index) => Compile(index, rule)).ToArray();
        _anyService = _rules.Where(rule => rule.Services is null).ToArray();
        _byService = _rules
            .Where(rule => rule.Services is not null)
            .SelectMany(rule => rule.Services!.Select(service => (Service: service, Rule: rule)))
            .GroupBy(pair => pair.Service, StringComparer.Ordinal)
            .ToDictionary(
                group => group.Key,
                group => group.Select(pair => pair.Rule).Distinct().ToArray(),
                StringComparer.Ordinal);
    }

    /// <summary>The set with no rules, matched before Alerting hands over its own.</summary>
    public static LogRuleSet Empty { get; } = new([]);

    /// <summary>The rules, in the order they were given.</summary>
    public IReadOnlyList<LogRuleMatch> Rules { get; }

    /// <summary>
    /// Counts each rule's matching lines per minute.
    /// </summary>
    /// <param name="records">A batch about to be written.</param>
    /// <returns>A count for each rule and minute with at least one matching line.</returns>
    public IReadOnlyList<LogRuleCount> Count(IReadOnlyList<LogRecord> records)
    {
        ArgumentNullException.ThrowIfNull(records);

        if (_rules.Length == 0 || records.Count == 0)
        {
            return [];
        }

        var hits = new int[_rules.Length];
        var counts = new Dictionary<(int Rule, long Minute), long>();

        foreach (var record in records)
        {
            var matched = Match(record, hits);

            if (matched == 0)
            {
                continue;
            }

            var ticks = record.Timestamp.UtcTicks;
            var minute = ticks - (ticks % TimeSpan.TicksPerMinute);

            for (var hit = 0; hit < matched; hit++)
            {
                var key = (hits[hit], minute);
                counts[key] = counts.GetValueOrDefault(key) + 1;
            }
        }

        return counts
            .Select(count => new LogRuleCount(
                _rules[count.Key.Rule].Rule.Rule,
                _rules[count.Key.Rule].Rule.Version,
                new DateTimeOffset(count.Key.Minute, TimeSpan.Zero),
                count.Value))
            .ToList();
    }

    /// <summary>
    /// How many rules a line matches. It allocates nothing unless a rule needs the message's words.
    /// </summary>
    /// <param name="record">The line.</param>
    /// <returns>The number of rules whose query it matches.</returns>
    public int Matching(LogRecord record)
    {
        ArgumentNullException.ThrowIfNull(record);

        return Match(record, null);
    }

    /// <summary>
    /// How many rules the prefilter leaves for a line: those whose service, level, and environment it could match.
    /// </summary>
    /// <param name="record">The line.</param>
    /// <returns>The number of rules its query would be tested against.</returns>
    public int Candidates(LogRecord record)
    {
        ArgumentNullException.ThrowIfNull(record);

        var candidates = 0;

        foreach (var rule in _anyService)
        {
            candidates += rule.Admits(record) ? 1 : 0;
        }

        foreach (var rule in _byService.GetValueOrDefault(record.ServiceName, _none))
        {
            candidates += rule.Admits(record) ? 1 : 0;
        }

        return candidates;
    }

    // Writes the indexes of the matching rules into hits, when given, and returns how many there are.
    private int Match(LogRecord record, int[]? hits)
    {
        IReadOnlySet<string>? words = null;
        var matched = 0;

        foreach (var rule in _anyService)
        {
            Test(rule, record, hits, ref words, ref matched);
        }

        foreach (var rule in _byService.GetValueOrDefault(record.ServiceName, _none))
        {
            Test(rule, record, hits, ref words, ref matched);
        }

        return matched;
    }

    private static void Test(
        Compiled rule,
        LogRecord record,
        int[]? hits,
        ref IReadOnlySet<string>? words,
        ref int matched)
    {
        if (!rule.Admits(record))
        {
            return;
        }

        if (rule.Matcher.NeedsWords)
        {
            words ??= MessageWords.Of(record.Body);
        }

        if (!rule.Matcher.Matches(record, words))
        {
            return;
        }

        if (hits is not null)
        {
            hits[matched] = rule.Index;
        }

        matched++;
    }

    private static Compiled Compile(int index, LogRuleMatch rule)
    {
        IReadOnlySet<string>? services = null;
        var minimum = LogSeverity.Unspecified;

        // Only what every line must satisfy narrows the rules: the plain terms ANDed at the top of the query.
        var required = rule.Condition is LogQueryAnd and ? and.Operands : [rule.Condition];

        foreach (var term in required.OfType<LogQueryTerm>().Where(term => !term.Negated && !term.Alternative))
        {
            if (term.Field == LogQueryField.Service && Services(term) is { } named)
            {
                services = services is null ? named : services.Intersect(named, StringComparer.Ordinal).ToHashSet();
            }
            else if (term.Field == LogQueryField.Level && Lowest(term) is { } lowest && lowest > minimum)
            {
                minimum = lowest;
            }
        }

        return new Compiled(index, rule, LogQueryMatcher.Compile(rule.Condition), services, minimum);
    }

    private static HashSet<string>? Services(LogQueryTerm term)
    {
        if (term.Wildcard || term.Op is not (null or LogQueryTerm.Is or LogQueryTerm.In))
        {
            return null;
        }

        return (term.Values ?? [term.Value]).ToHashSet(StringComparer.Ordinal);
    }

    private static LogSeverity? Lowest(LogQueryTerm term)
    {
        if (term.Values is { } values)
        {
            var levels = values.Select(Level).ToList();

            return levels.Contains(null) ? null : levels.Min();
        }

        return (term.Op, Level(term.Value)) switch
        {
            (_, null) => null,
            (null or LogQueryTerm.Is or LogQueryTerm.AtLeast, var level) => level,
            (LogQueryTerm.Above, var level) => level + 1,
            _ => null,
        };
    }

    private static LogSeverity? Level(string name) => LogLevelNames.TryParse(name, out var level) ? level : null;

    // One rule, compiled, with what the prefilter knows of it.
    private sealed class Compiled(
        int index,
        LogRuleMatch rule,
        LogQueryMatcher matcher,
        IReadOnlySet<string>? services,
        LogSeverity minimum)
    {
        public int Index { get; } = index;

        public LogRuleMatch Rule { get; } = rule;

        public LogQueryMatcher Matcher { get; } = matcher;

        public IReadOnlySet<string>? Services { get; } = services;

        // The checks cheaper than the query: the environment and the lowest level.
        public bool Admits(LogRecord record) =>
            record.Severity >= minimum
            && (Rule.Environment is null || string.Equals(Rule.Environment, record.Environment, StringComparison.Ordinal));
    }
}
