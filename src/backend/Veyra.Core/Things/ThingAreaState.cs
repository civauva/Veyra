namespace Veyra.Core.Things;

/// <summary>How one area of a thing's page is, from the thing's open alerts (ADR 0058).</summary>
/// <param name="Area">The area, such as <c>now</c> or <c>backups</c>.</param>
/// <param name="Health"><c>Warning</c>, <c>Caution</c>, or <c>Ok</c>, as the alert severities are spelled.</param>
/// <param name="Alerts">How many open alerts belong to it; for <c>now</c>, every open alert of the thing.</param>
public sealed record ThingAreaState(string Area, string Health, int Alerts);
