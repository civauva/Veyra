using Veyra.Core.Alerts;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// An alert rule on a log query (ADR 0060 section 5): its query, its window and count, its level, what it is on, and
/// what its alert means and how to fix it.
/// </summary>
/// <param name="Id">The rule's ID.</param>
/// <param name="Name">Its name, unique whatever the case.</param>
/// <param name="Query">The query as it was typed.</param>
/// <param name="Version">The version of its query; a changed query or environment raises it.</param>
/// <param name="VersionSince">When the version began.</param>
/// <param name="Environment">The only environment whose lines count, or null for all.</param>
/// <param name="Subject">The service or host its alert is on.</param>
/// <param name="Window">How far back it counts, from 1 to 60 minutes.</param>
/// <param name="Comparison">Whether too many lines alert, or too few.</param>
/// <param name="Threshold">The count it compares with.</param>
/// <param name="Severity">The level of its alert (ADR 0061).</param>
/// <param name="Meaning">What its alert means.</param>
/// <param name="Fix">How to fix what it found.</param>
/// <param name="Enabled">Whether it is checked.</param>
/// <param name="Channels">The channels it sends to; none means every channel that wants its level.</param>
/// <param name="CreatedAt">When it was saved first.</param>
/// <param name="CreatedBy">Who saved it first.</param>
/// <param name="UpdatedAt">When it was saved last.</param>
/// <param name="UpdatedBy">Who saved it last.</param>
internal sealed record LogRule(
    Guid Id,
    string Name,
    string Query,
    int Version,
    DateTimeOffset VersionSince,
    string? Environment,
    AlertSubject Subject,
    TimeSpan Window,
    LogRuleComparison Comparison,
    long Threshold,
    AlertSeverity Severity,
    string Meaning,
    string Fix,
    bool Enabled,
    IReadOnlyList<Guid> Channels,
    DateTimeOffset CreatedAt,
    string CreatedBy,
    DateTimeOffset UpdatedAt,
    string UpdatedBy)
{
    /// <summary>The rule name of its alerts, <c>log:</c> and its ID.</summary>
    public string Key => LogRuleIds.Of(Id);
}
