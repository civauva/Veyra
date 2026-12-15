namespace Veyra.Query.Topology;

/// <summary>One block on the map (VEY-125, ADR 0043).</summary>
/// <param name="Id">Stable ID: <c>kind:environment:name</c>.</param>
/// <param name="Kind">
/// <c>service</c>, <c>database</c>, <c>external</c>, <c>host</c>, <c>container</c>, <c>agent</c>, or <c>check</c>.
/// </param>
/// <param name="Name">Its name.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
/// <param name="Host">The host it runs on, or <see langword="null"/>.</param>
/// <param name="Column"><c>entry</c>, <c>services</c>, or <c>data</c>, left to right.</param>
/// <param name="Row">Its order within its column, top to bottom.</param>
/// <param name="Label">A short kind word: Service, PostgreSQL, SQL Server, HTTP host, Queue.</param>
/// <param name="State"><c>ok</c>, <c>warning</c>, or <c>critical</c>: its worst open alert.</param>
/// <param name="Alerts">Its open alerts.</param>
/// <param name="CallsPerSecond">Incoming calls per second, or <see langword="null"/>.</param>
/// <param name="ErrorRatio">The share of incoming calls that failed, or <see langword="null"/>.</param>
/// <param name="P95Ms">The 95th percentile of an incoming call in milliseconds, or <see langword="null"/>.</param>
/// <param name="Href">The screen that shows it, or <see langword="null"/> for an outside block.</param>
/// <param name="System">The system it belongs to, by ID, or <see langword="null"/>.</param>
/// <param name="Criticality"><c>critical</c>, <c>normal</c>, <c>low</c>, or <see langword="null"/>.</param>
/// <param name="Pinned">Where someone pinned it, in map units, or <see langword="null"/>.</param>
/// <param name="Declared">Whether only a declared dependency names it: no telemetry has seen it.</param>
/// <param name="Check">
/// An uptime check's state, <c>up</c>, <c>down</c>, <c>waiting</c>, or <c>paused</c> (ADR 0049); <see langword="null"/>
/// for every other block.
/// </param>
/// <param name="StandsFor">
/// The names of the blocks someone said are the same as this one (ADR 0055), whose calls it shows; empty for none.
/// </param>
/// <param name="Size">The size someone gave its card (VEY-169), or <see langword="null"/> for the card's own size.</param>
/// <param name="FirstSeen">
/// When it was first seen (ADR 0074), or <see langword="null"/> when not yet remembered.
/// </param>
/// <param name="Quiet">
/// Whether it was seen before but not in the window (ADR 0074): drawn faded, with no figures and no lines.
/// </param>
/// <param name="LastSeen">When a quiet block was last seen; <see langword="null"/> for one seen in the window.</param>
/// <param name="SilentSince">
/// Since when a block that stopped reporting has sent nothing, while its not-reporting alert is open (VEY-249); otherwise
/// <see langword="null"/>.
/// </param>
public sealed record TopologyNodeResponse(
    string Id,
    string Kind,
    string Name,
    string? Environment,
    string? Host,
    string Column,
    int Row,
    string Label,
    string State,
    int Alerts,
    double? CallsPerSecond,
    double? ErrorRatio,
    double? P95Ms,
    string? Href,
    string? System = null,
    string? Criticality = null,
    Catalog.TopologyPoint? Pinned = null,
    bool Declared = false,
    string? Check = null,
    IReadOnlyList<string>? StandsFor = null,
    Catalog.TopologySize? Size = null,
    DateTimeOffset? FirstSeen = null,
    bool Quiet = false,
    DateTimeOffset? LastSeen = null,
    DateTimeOffset? SilentSince = null);
