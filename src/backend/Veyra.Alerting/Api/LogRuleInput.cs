namespace Veyra.Alerting.Api;

/// <summary>
/// An alert rule on a log query as the editor sends it (ADR 0060 section 5). Every field is checked on the server;
/// a missing or wrong one is named in the answer.
/// </summary>
/// <param name="Name">Its name, 1 to 120 characters, unique whatever the case.</param>
/// <param name="Query">The log query whose lines count, as typed in Explore, without a stage.</param>
/// <param name="Environment">The only environment whose lines count; empty or null for every environment.</param>
/// <param name="SubjectKind">What the alert is on: <c>service</c> or <c>host</c>.</param>
/// <param name="SubjectName">The service's or host's name.</param>
/// <param name="WindowMinutes">How far back it counts, from 1 to 60 minutes.</param>
/// <param name="Comparison"><c>above</c> to alert on more lines than the threshold, <c>below</c> on fewer.</param>
/// <param name="Threshold">The count: at least 0 above, at least 1 below.</param>
/// <param name="Severity"><c>critical</c>, <c>warning</c>, or <c>advice</c> (ADR 0061).</param>
/// <param name="Meaning">What the alert means; required.</param>
/// <param name="Fix">How to fix what it found; required.</param>
/// <param name="Enabled">Whether it is checked; on when left out.</param>
/// <param name="Channels">The channels it sends to; none means every channel that wants its level.</param>
public sealed record LogRuleInput(
    string? Name,
    string? Query,
    string? Environment,
    string? SubjectKind,
    string? SubjectName,
    int? WindowMinutes,
    string? Comparison,
    long? Threshold,
    string? Severity,
    string? Meaning,
    string? Fix,
    bool? Enabled,
    IReadOnlyList<Guid>? Channels);
