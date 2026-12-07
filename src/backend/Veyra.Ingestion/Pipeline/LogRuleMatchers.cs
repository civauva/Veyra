using Veyra.Core.LogRules;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// Holds the log rules the log writer matches (ADR 0060 section 5). Alerting replaces the set whole when a rule
/// changes; a batch being written keeps the set it started with.
/// </summary>
internal sealed class LogRuleMatchers : ILogRuleMatchers
{
    private LogRuleSet _current = LogRuleSet.Empty;

    /// <inheritdoc />
    public LogRuleSet Current => Volatile.Read(ref _current);

    /// <inheritdoc />
    public void Use(LogRuleSet rules)
    {
        ArgumentNullException.ThrowIfNull(rules);

        Volatile.Write(ref _current, rules);
    }
}
