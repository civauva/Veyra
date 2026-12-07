using System.Collections.Concurrent;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// The names and directions of the alert rules on log queries, by their alerts' rule name, for the places that word an
/// alert from its rule name alone: notifications, incident titles, and the digest.
/// </summary>
/// <remarks>
/// <see cref="LogRuleBook"/> remembers each rule here whenever it reads them. A rule's entry stays after the rule is
/// deleted, so its last alerts keep their wording; each key is a rule's own ID, so rules never overwrite each other.
/// </remarks>
internal static class LogRuleTitles
{
    private static readonly ConcurrentDictionary<string, LogRule> _rules = new(StringComparer.Ordinal);

    /// <summary>Remembers a rule as it is now.</summary>
    /// <param name="rule">The rule.</param>
    public static void Remember(LogRule rule)
    {
        ArgumentNullException.ThrowIfNull(rule);

        _rules[rule.Key] = rule;
    }

    /// <summary>The rule behind an alert's rule name, as last read.</summary>
    /// <param name="rule">The alert's rule name, <c>log:</c> and an ID.</param>
    /// <returns>The rule, or null when it is not a log rule's or was never read.</returns>
    public static LogRule? Find(string rule) => _rules.GetValueOrDefault(rule);

    /// <summary>Whether fewer lines are worse for a rule's alert: true for a rule that alerts on too few.</summary>
    /// <param name="rule">The alert's rule name.</param>
    /// <returns>True for a log rule that alerts on too few lines.</returns>
    public static bool LowerIsWorse(string rule) => Find(rule)?.Comparison == LogRuleComparison.Below;
}
