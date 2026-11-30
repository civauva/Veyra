namespace Veyra.Alerting.Issues;

/// <summary>A route an issue happened on (<c>http.route</c>), with how often (VEY-98).</summary>
/// <param name="Route">The route.</param>
/// <param name="Count">Its errors there, as long as the issue has been kept.</param>
/// <param name="LastSeen">When it last happened there.</param>
public sealed record IssueRoute(string Route, long Count, DateTimeOffset LastSeen);
