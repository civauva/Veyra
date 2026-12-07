namespace Veyra.Query.Things.Api;

/// <summary>A thing's row and strip of areas (ADR 0058), from its open alerts.</summary>
/// <param name="Kind">The kind: <c>service</c>, <c>database</c>, <c>host</c>, <c>container</c>, <c>job</c>, or
/// <c>check</c>.</param>
/// <param name="Name">The name it was asked by.</param>
/// <param name="Environment">Its environment; null for none.</param>
/// <param name="Health">
/// <c>Critical</c>, <c>Warning</c>, or <c>Ok</c>: the worst of its open alerts; advice never counts (ADR 0061).
/// </param>
/// <param name="Criticals">How many of its open alerts are critical.</param>
/// <param name="Warnings">How many of its open alerts are warnings.</param>
/// <param name="Areas">Its areas: <c>now</c> first, then the rest worst first, alike ones in the kind's order.</param>
public sealed record ThingSummaryResponse(
    string Kind,
    string Name,
    string? Environment,
    string Health,
    int Criticals,
    int Warnings,
    IReadOnlyList<ThingAreaResponse> Areas);
