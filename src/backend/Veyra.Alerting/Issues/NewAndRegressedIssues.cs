namespace Veyra.Alerting.Issues;

/// <summary>The issues that began in a window or came back in it, for the weekly digest (VEY-123).</summary>
/// <param name="New">How many issues were first seen in the window.</param>
/// <param name="Regressed">How many came back in it after someone resolved them.</param>
/// <param name="Busiest">The busiest of both, the most errors in the window first.</param>
public sealed record NewAndRegressedIssues(int New, int Regressed, IReadOnlyList<IssueListItem> Busiest);
