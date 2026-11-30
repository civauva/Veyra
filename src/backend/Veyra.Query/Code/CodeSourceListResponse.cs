namespace Veyra.Query.Code;

/// <summary>Every code source, by service (ADR 0034).</summary>
/// <param name="Items">The code sources.</param>
public sealed record CodeSourceListResponse(IReadOnlyList<CodeSourceResponse> Items);
