namespace Veyra.Uptime.Api;

/// <summary>A page of a check's results, the newest first.</summary>
/// <param name="Results">The results.</param>
/// <param name="Next">The <c>before</c> to ask for the next page with; null on the last page.</param>
public sealed record ResultPageResponse(IReadOnlyList<ResultResponse> Results, DateTimeOffset? Next);
