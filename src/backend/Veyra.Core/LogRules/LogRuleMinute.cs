namespace Veyra.Core.LogRules;

/// <summary>The lines a rule matched in one minute.</summary>
/// <param name="Minute">The start of the minute, in UTC.</param>
/// <param name="Lines">How many lines matched.</param>
public sealed record LogRuleMinute(DateTimeOffset Minute, long Lines);
