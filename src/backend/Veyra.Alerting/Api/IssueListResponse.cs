namespace Veyra.Alerting.Api;

/// <summary>The issues seen in a window, those with the most errors in it first (VEY-98).</summary>
/// <param name="Items">The issues.</param>
public sealed record IssueListResponse(IReadOnlyList<IssueResponse> Items);
