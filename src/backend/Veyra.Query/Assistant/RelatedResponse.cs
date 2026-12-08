namespace Veyra.Query.Assistant;

/// <summary>What belongs with a thing, for the Assistant's Related and What to do (ADR 0070).</summary>
/// <param name="Related">At most eight links, the most relevant first.</param>
/// <param name="Fixes">Per open alert on the thing, who may act on it.</param>
public sealed record RelatedResponse(IReadOnlyList<RelatedLinkResponse> Related, IReadOnlyList<RelatedFixResponse> Fixes);
