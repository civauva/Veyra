namespace Veyra.Query.Topology;

/// <summary>A block someone hid from the map, for the screen's Hidden tray (ADR 0043).</summary>
/// <param name="Id">Its map ID.</param>
/// <param name="Name">Its name.</param>
/// <param name="Label">Its kind word.</param>
public sealed record TopologyHiddenResponse(string Id, string Name, string Label);
