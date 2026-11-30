namespace Veyra.Alerting.Api;

/// <summary>An issue as the API answers it, with its figures of the window (VEY-98, ADR 0036).</summary>
/// <param name="Id">The issue's ID.</param>
/// <param name="Environment">The environment, or <see langword="null"/> for records that name none.</param>
/// <param name="Service">The service.</param>
/// <param name="Type">The exception's type.</param>
/// <param name="Function">The function it was caught in, or <see langword="null"/>.</param>
/// <param name="Message">The message with its values taken out.</param>
/// <param name="State"><c>Open</c>, <c>Resolved</c>, or <c>Ignored</c>.</param>
/// <param name="Count">Its errors in the window.</param>
/// <param name="Occurrences">Its errors in all, as long as it has been kept.</param>
/// <param name="Users">The users it reached in the window.</param>
/// <param name="Trend">Its errors in up to 24 equal parts of the window, oldest first.</param>
/// <param name="FirstSeen">When its first error happened.</param>
/// <param name="LastSeen">When its latest error happened.</param>
/// <param name="FirstVersion">The release of its first error.</param>
/// <param name="LastVersion">The release of its latest error.</param>
/// <param name="NewInRelease">Whether it first appeared in its service's latest release.</param>
/// <param name="StateChangedAt">When someone last resolved, ignored, or reopened it.</param>
/// <param name="StateChangedBy">Who did.</param>
/// <param name="ResolvedVersion">The latest release when it was resolved.</param>
/// <param name="RegressedAt">When it came back after being resolved.</param>
/// <param name="RegressedVersion">The release it came back in.</param>
public sealed record IssueResponse(
    long Id,
    string? Environment,
    string Service,
    string Type,
    string? Function,
    string Message,
    string State,
    long Count,
    long Occurrences,
    int Users,
    IReadOnlyList<int> Trend,
    DateTimeOffset FirstSeen,
    DateTimeOffset LastSeen,
    string? FirstVersion,
    string? LastVersion,
    bool NewInRelease,
    DateTimeOffset? StateChangedAt,
    string? StateChangedBy,
    string? ResolvedVersion,
    DateTimeOffset? RegressedAt,
    string? RegressedVersion);
