namespace Veyra.Query.Things.Api;

/// <summary>One area of a thing's strip (ADR 0058).</summary>
/// <param name="Area">The area, such as <c>now</c>, <c>routes</c>, or <c>backups</c>.</param>
/// <param name="Health">
/// <c>Critical</c>, <c>Warning</c>, <c>Advice</c>, or <c>Ok</c>: the worst open alert whose rule belongs to the area.
/// </param>
/// <param name="Alerts">How many open alerts belong to it; for <c>now</c>, every open alert of the thing.</param>
public sealed record ThingAreaResponse(string Area, string Health, int Alerts);
