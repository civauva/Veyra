namespace Veyra.Query.Topology.Maps;

/// <summary>A topology map as the list of maps names it (ADR 0078).</summary>
/// <param name="Id">Its ID.</param>
/// <param name="Name">Its name.</param>
/// <param name="Zones">How many zones it has.</param>
/// <param name="Blocks">How many blocks it has.</param>
/// <param name="Linked">How many of them are linked to a real block.</param>
/// <param name="Version">Its version.</param>
/// <param name="SavedBy">Who saved it last.</param>
/// <param name="SavedAt">When it was saved last.</param>
public sealed record TopologyMapSummary(
    string Id,
    string Name,
    int Zones,
    int Blocks,
    int Linked,
    long Version,
    string SavedBy,
    DateTimeOffset SavedAt);
