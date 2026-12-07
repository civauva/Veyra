using Veyra.Core.Alerts;

namespace Veyra.Alerting.LogRules;

/// <summary>A rule as an Editor saves it, validated: everything but what Veyra keeps itself.</summary>
/// <param name="Name">Its name.</param>
/// <param name="Query">The query, which parses without a stage.</param>
/// <param name="Environment">The only environment whose lines count, or null for all.</param>
/// <param name="Subject">The service or host its alert is on.</param>
/// <param name="Window">How far back it counts.</param>
/// <param name="Comparison">Whether too many lines alert, or too few.</param>
/// <param name="Threshold">The count it compares with.</param>
/// <param name="Severity">The level of its alert.</param>
/// <param name="Meaning">What its alert means.</param>
/// <param name="Fix">How to fix what it found.</param>
/// <param name="Enabled">Whether it is checked.</param>
/// <param name="Channels">The channels it sends to; none means every channel that wants its level.</param>
internal sealed record LogRuleDraft(
    string Name,
    string Query,
    string? Environment,
    AlertSubject Subject,
    TimeSpan Window,
    LogRuleComparison Comparison,
    long Threshold,
    AlertSeverity Severity,
    string Meaning,
    string Fix,
    bool Enabled,
    IReadOnlyList<Guid> Channels);
