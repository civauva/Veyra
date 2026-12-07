namespace Veyra.Core.LogRules;

/// <summary>
/// How many lines one version of a log rule matched in one minute (ADR 0060 section 5). Storage adds these up in the
/// same transaction as the lines, so a retried batch counts once.
/// </summary>
/// <param name="Rule">The rule's ID.</param>
/// <param name="Version">The version of its query that matched them.</param>
/// <param name="Minute">The start of the minute, in UTC.</param>
/// <param name="Lines">How many lines matched.</param>
public sealed record LogRuleCount(Guid Rule, int Version, DateTimeOffset Minute, long Lines);
