namespace Veyra.Query.Things.Api;

/// <summary>The state of one pinned thing, for its dot in the menu (ADR 0058).</summary>
/// <param name="Id">The thing's ID, as it was asked for.</param>
/// <param name="Health"><c>Warning</c>, <c>Caution</c>, or <c>Ok</c>: the worst of its open alerts.</param>
public sealed record ThingStateResponse(string Id, string Health);
