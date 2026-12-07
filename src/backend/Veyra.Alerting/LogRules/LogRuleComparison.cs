namespace Veyra.Alerting.LogRules;

/// <summary>When a log rule alerts: on too many matching lines in its window, or on too few.</summary>
internal enum LogRuleComparison
{
    /// <summary>More lines than the threshold matched, such as failed charges.</summary>
    Above = 1,

    /// <summary>Fewer lines than the threshold matched, such as orders that stopped arriving.</summary>
    Below = 2,
}
