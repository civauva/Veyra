namespace Veyra.Query.Things.Api;

/// <summary>The display names a person may see (ADR 0072).</summary>
/// <param name="Items">The names, by kind and name.</param>
public sealed record DisplayNameListResponse(IReadOnlyList<DisplayNameResponse> Items);
