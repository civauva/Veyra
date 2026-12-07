namespace Veyra.Core.LogRules;

/// <summary>
/// The log rules the log writer matches as lines are written (ADR 0060 section 5). Alerting compiles them into one set
/// and hands it over whole whenever a rule changes; Ingestion runs the current set over each batch before storing it.
/// </summary>
public interface ILogRuleMatchers
{
    /// <summary>The set in use, or <see cref="LogRuleSet.Empty"/> before Alerting has handed one over.</summary>
    LogRuleSet Current { get; }

    /// <summary>Replaces the set in use; the next batch is matched against it.</summary>
    /// <param name="rules">The compiled rules.</param>
    void Use(LogRuleSet rules);
}
