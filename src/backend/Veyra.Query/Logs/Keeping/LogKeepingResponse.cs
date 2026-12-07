namespace Veyra.Query.Logs.Keeping;

/// <summary>
/// Settings → Logs: which lines are dropped as they arrive and which are kept longer (ADR 0060, section 7).
/// </summary>
/// <param name="Drop">The drop rules, in order.</param>
/// <param name="Keep">The keep rules, in order: a line takes the days of the first rule it matches.</param>
/// <param name="DroppedBelowLevelLastHour">
/// Lines dropped in the last hour because they were below their ingestion key's minimum level.
/// </param>
/// <param name="RetentionDays">How many days every line is kept, from Settings → Storage.</param>
/// <param name="DailyBytes">
/// The logs' average size per day, for the space a rule keeps or saves; null when unknown.
/// </param>
/// <param name="MostDropRules">How many drop rules there may be.</param>
/// <param name="MostKeepRules">How many keep rules there may be.</param>
/// <param name="FewestKeepDays">The fewest days a keep rule keeps lines.</param>
/// <param name="MostKeepDays">The most days a keep rule keeps lines.</param>
public sealed record LogKeepingResponse(
    IReadOnlyList<LogDropRuleResponse> Drop,
    IReadOnlyList<LogKeepRuleResponse> Keep,
    long DroppedBelowLevelLastHour,
    int RetentionDays,
    long? DailyBytes,
    int MostDropRules,
    int MostKeepRules,
    int FewestKeepDays,
    int MostKeepDays);
