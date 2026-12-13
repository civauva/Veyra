namespace Veyra.Query.Topology.Maps;

/// <summary>
/// A block of a topology map (ADR 0078). Linked, it shows the real block's health and figures; unlinked, it is drawn
/// only, such as a firewall or a vendor telemetry never sees.
/// </summary>
/// <param name="Id">Its ID on the map.</param>
/// <param name="Name">Its name on the map.</param>
/// <param name="Kind">
/// Its kind and icon: <c>service</c>, <c>database</c>, <c>host</c>, <c>outside</c>, <c>check</c>, <c>network</c>,
/// <c>user</c>, <c>vendor</c>, or <c>other</c>.
/// </param>
/// <param name="Link">The dependency map's block it stands for, such as <c>service:production:orders-api</c>, or null.</param>
/// <param name="Zone">The zone it is in, or null.</param>
/// <param name="X">Its left edge, in map units.</param>
/// <param name="Y">Its top edge, in map units.</param>
/// <param name="Criticality"><c>critical</c>, <c>normal</c>, <c>low</c>, or null.</param>
/// <param name="Note">Why it is there, or null.</param>
/// <param name="Width">Its width in map units, or null for the standard card (ADR 0080).</param>
/// <param name="Height">Its height in map units, or null for the standard card.</param>
/// <param name="Pinned">Whether Arrange and Group leave it where it is.</param>
public sealed record TopologyMapBlock(
    string Id,
    string Name,
    string Kind,
    string? Link,
    string? Zone,
    double X,
    double Y,
    string? Criticality = null,
    string? Note = null,
    double? Width = null,
    double? Height = null,
    bool Pinned = false);
