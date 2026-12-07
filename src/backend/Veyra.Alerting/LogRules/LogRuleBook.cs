using Veyra.Core.LogQueries;
using Veyra.Core.LogRules;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// The alert rules on log queries as Veyra uses them (ADR 0060 section 5): read from the store, each query parsed
/// again, and the rules that are on compiled into one set that the log writer matches as lines are written.
/// </summary>
/// <remarks>
/// A query that no longer parses, as after a change of the grammar, leaves its rule out of the set and says why, so
/// nothing stops counting without a trace. The book is read again before every check and after every change, so a
/// saved rule counts from the next batch.
/// </remarks>
/// <param name="store">The rules.</param>
/// <param name="matchers">Where the log writer finds the set; none where Veyra stores no logs.</param>
internal sealed class LogRuleBook(LogRuleStore store, ILogRuleMatchers? matchers = null)
{
    private IReadOnlyList<LogRuleState> _rules = [];

    /// <summary>The rules as last read, by name.</summary>
    public IReadOnlyList<LogRuleState> Rules => Volatile.Read(ref _rules);

    /// <summary>
    /// Reads the rules again, hands those that are on and parse to the log writer, and remembers their names.
    /// </summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Every rule, with whether its query still parses.</returns>
    public async Task<IReadOnlyList<LogRuleState>> RefreshAsync(CancellationToken cancellationToken)
    {
        var rules = (await store.ListAsync(cancellationToken))
            .Select(rule => (Rule: rule, Parse: LogQueryParser.Parse(rule.Query)))
            .ToList();

        matchers?.Use(new LogRuleSet(
            rules
                .Where(rule => rule.Rule.Enabled && rule.Parse.Root is not null)
                .Select(rule => new LogRuleMatch(
                    rule.Rule.Id,
                    rule.Rule.Version,
                    rule.Rule.Environment,
                    rule.Parse.Root!))
                .ToList()));

        var states = rules
            .Select(rule => new LogRuleState(rule.Rule, rule.Parse.Error?.Message))
            .ToList();

        foreach (var state in states)
        {
            LogRuleTitles.Remember(state.Rule);
        }

        Volatile.Write(ref _rules, states);

        return states;
    }
}
