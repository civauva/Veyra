namespace Veyra.Alerting.Issues;

/// <summary>An issue with its figures of the window and its routes, for its page (VEY-98).</summary>
/// <param name="Issue">The issue.</param>
/// <param name="InRange">Its errors in the window.</param>
/// <param name="Users">The users it reached in the window.</param>
/// <param name="Trend">Its errors in up to 24 equal parts of the window, oldest first.</param>
/// <param name="Routes">The routes it happened on, the most first, at most ten.</param>
/// <param name="NewInRelease">Whether it first appeared in its service's latest release.</param>
public sealed record IssueDetail(
    Issue Issue,
    long InRange,
    int Users,
    IReadOnlyList<int> Trend,
    IReadOnlyList<IssueRoute> Routes,
    bool NewInRelease);
