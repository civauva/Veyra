namespace Veyra.Query.Topology.Maps;

/// <summary>What a save of a topology map came to.</summary>
/// <param name="Saved">The map as saved, or null when it was not.</param>
/// <param name="Current">The map as it stands, when the save came from an older version.</param>
/// <param name="Missing">Whether there is no such map.</param>
/// <param name="NameTaken">Whether another map already has the name.</param>
internal sealed record TopologyMapSave(
    TopologyMapDocument? Saved,
    TopologyMapDocument? Current = null,
    bool Missing = false,
    bool NameTaken = false);
