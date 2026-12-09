namespace Veyra.Query.Topology;

/// <summary>
/// A block the map has seen (ADR 0074): what it was, and when it was first and last seen, so it can stay on the map,
/// faded, while it is quiet.
/// </summary>
/// <param name="NodeId">Its node ID, <c>kind:environment:name</c>.</param>
/// <param name="Kind">Its kind, as the map answers it.</param>
/// <param name="Name">Its name in telemetry.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
/// <param name="Column">Its column: entry, services, or data.</param>
/// <param name="Host">The host it ran on, or <see langword="null"/>.</param>
/// <param name="Label">What the map calls its kind, such as "Service".</param>
/// <param name="Href">Its own screen, or <see langword="null"/>.</param>
/// <param name="FirstSeen">When the map first saw it.</param>
/// <param name="LastSeen">When the map last saw it, at most an hour behind.</param>
internal sealed record SeenBlock(
    string NodeId,
    string Kind,
    string Name,
    string? Environment,
    string Column,
    string? Host,
    string Label,
    string? Href,
    DateTimeOffset FirstSeen,
    DateTimeOffset LastSeen);
