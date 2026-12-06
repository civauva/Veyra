namespace Veyra.Query.Things.Api;

/// <summary>A thing's row and strip of areas (ADR 0058), from its open alerts.</summary>
/// <param name="Kind">The kind: <c>service</c>, <c>database</c>, <c>host</c>, <c>container</c>, <c>job</c>, or
/// <c>check</c>.</param>
/// <param name="Name">The name it was asked by.</param>
/// <param name="Environment">Its environment; null for none.</param>
/// <param name="Health"><c>Warning</c>, <c>Caution</c>, or <c>Ok</c>: the worst of its open alerts.</param>
/// <param name="Warnings">How many of its open alerts are warnings.</param>
/// <param name="Cautions">How many of its open alerts are cautions.</param>
/// <param name="Areas">Its areas: <c>now</c> first, then the rest worst first, alike ones in the kind's order.</param>
public sealed record ThingSummaryResponse(
    string Kind,
    string Name,
    string? Environment,
    string Health,
    int Warnings,
    int Cautions,
    IReadOnlyList<ThingAreaResponse> Areas);
