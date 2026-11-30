namespace Veyra.Alerting.Api;

/// <summary>A route an issue happened on, with how often (VEY-98).</summary>
/// <param name="Route">The route (<c>http.route</c>).</param>
/// <param name="Count">Its errors there, as long as the issue has been kept.</param>
/// <param name="LastSeen">When it last happened there.</param>
public sealed record IssueRouteResponse(string Route, long Count, DateTimeOffset LastSeen);
