namespace Veyra.Query.Things.Api;

/// <summary>The state of one pinned thing, for its dot in the menu (ADR 0058).</summary>
/// <param name="Id">The thing's ID, as it was asked for.</param>
/// <param name="Health">
/// <c>Critical</c>, <c>Warning</c>, or <c>Ok</c>: the worst of its open alerts; advice never counts (ADR 0061).
/// </param>
public sealed record ThingStateResponse(string Id, string Health);
