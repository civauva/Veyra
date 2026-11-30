namespace Veyra.Alerting.Issues;

/// <summary>An issue as the list shows it, with its figures of the window (VEY-98).</summary>
/// <param name="Issue">The issue.</param>
/// <param name="InRange">Its errors in the window.</param>
/// <param name="Users">The users it reached in the window (<c>enduser.id</c>).</param>
/// <param name="Trend">Its errors in up to 24 equal parts of the window, oldest first.</param>
/// <param name="NewInRelease">Whether it first appeared in the latest release its service sent errors from.</param>
public sealed record IssueListItem(Issue Issue, long InRange, int Users, IReadOnlyList<int> Trend, bool NewInRelease);
