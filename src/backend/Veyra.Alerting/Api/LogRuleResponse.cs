using Veyra.Alerting.LogRules;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Api;

/// <summary>An alert rule on a log query (ADR 0060 section 5), in the words the editor sends it back.</summary>
/// <param name="Id">Its ID.</param>
/// <param name="Rule">The rule name of its alerts, <c>log:</c> and its ID, for the Alerts list and its page.</param>
/// <param name="Name">Its name.</param>
/// <param name="Query">The log query whose lines count.</param>
/// <param name="Environment">The only environment whose lines count, or null for every one.</param>
/// <param name="SubjectKind"><c>service</c> or <c>host</c>: what its alert is on.</param>
/// <param name="SubjectName">The service's or host's name.</param>
/// <param name="WindowMinutes">How far back it counts.</param>
/// <param name="Comparison"><c>above</c> or <c>below</c>.</param>
/// <param name="Threshold">The count it compares with.</param>
/// <param name="Severity"><c>critical</c>, <c>warning</c>, or <c>advice</c>.</param>
/// <param name="Meaning">What its alert means.</param>
/// <param name="Fix">How to fix what it found.</param>
/// <param name="Enabled">Whether it is checked.</param>
/// <param name="Channels">The channels it sends to; none means every channel that wants its level.</param>
/// <param name="Version">Its version, one more with every change of the query or the environment.</param>
/// <param name="VersionSince">When its version began: a rule on too few lines alerts only a window later.</param>
/// <param name="Broken">Why its query no longer parses, as after a change of the grammar; null when it parses.</param>
/// <param name="Open">The level of its open alert, or null when none is open.</param>
/// <param name="CreatedAt">When it was saved first.</param>
/// <param name="CreatedBy">Who saved it first.</param>
/// <param name="UpdatedAt">When it was saved last.</param>
/// <param name="UpdatedBy">Who saved it last.</param>
public sealed record LogRuleResponse(
    Guid Id,
    string Rule,
    string Name,
    string Query,
    string? Environment,
    string SubjectKind,
    string SubjectName,
    int WindowMinutes,
    string Comparison,
    long Threshold,
    string Severity,
    string Meaning,
    string Fix,
    bool Enabled,
    IReadOnlyList<Guid> Channels,
    int Version,
    DateTimeOffset VersionSince,
    string? Broken,
    AlertSeverity? Open,
    DateTimeOffset CreatedAt,
    string CreatedBy,
    DateTimeOffset UpdatedAt,
    string UpdatedBy)
{
    /// <summary>A rule as the API answers it.</summary>
    /// <param name="state">The rule, with whether its query parses.</param>
    /// <param name="open">The level of its open alert, if any.</param>
    /// <returns>The answer.</returns>
    internal static LogRuleResponse From(LogRuleState state, AlertSeverity? open)
    {
        var rule = state.Rule;

        return new LogRuleResponse(
            rule.Id,
            rule.Key,
            rule.Name,
            rule.Query,
            rule.Environment,
            rule.Subject.KindName,
            rule.Subject.Name,
            (int)rule.Window.TotalMinutes,
            rule.Comparison == LogRuleComparison.Below ? "below" : "above",
            rule.Threshold,
            rule.Severity.ToString().ToLowerInvariant(),
            rule.Meaning,
            rule.Fix,
            rule.Enabled,
            rule.Channels,
            rule.Version,
            rule.VersionSince,
            state.Broken,
            open,
            rule.CreatedAt,
            rule.CreatedBy,
            rule.UpdatedAt,
            rule.UpdatedBy);
    }
}
