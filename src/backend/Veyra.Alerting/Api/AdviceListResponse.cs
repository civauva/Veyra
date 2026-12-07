namespace Veyra.Alerting.Api;

/// <summary>A page of the Advice list (ADR 0067), with the rows per thing and how many there are.</summary>
/// <param name="Rows">The page's rows, in the order asked for.</param>
/// <param name="Things">
/// Every thing with rows under the filters other than <c>thing</c>, the most rows first, then by name.
/// </param>
/// <param name="Total">The rows under every filter.</param>
/// <param name="NextCursor">The cursor of the next page, or null after the last.</param>
public sealed record AdviceListResponse(
    IReadOnlyList<AdviceRowResponse> Rows,
    IReadOnlyList<AdviceThingResponse> Things,
    int Total,
    string? NextCursor);
