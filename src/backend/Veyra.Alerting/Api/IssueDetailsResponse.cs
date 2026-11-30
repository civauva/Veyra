namespace Veyra.Alerting.Api;

/// <summary>An issue's page (VEY-98): the issue, its routes, and the log query of its errors.</summary>
/// <param name="Issue">The issue with its figures of the window.</param>
/// <param name="Routes">The routes it happened on, the most first, at most ten.</param>
/// <param name="Query">
/// The log query that finds its errors (ADR 0024), such as
/// <c>service:shop-api exception.type:System.TimeoutException code.function.name:PspClient.Authorize</c>.
/// </param>
public sealed record IssueDetailsResponse(
    IssueResponse Issue,
    IReadOnlyList<IssueRouteResponse> Routes,
    string Query);
