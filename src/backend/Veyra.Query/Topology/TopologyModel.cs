using Veyra.Core.Security;

namespace Veyra.Query.Topology;

/// <summary>The model as one read built it (ADR 0052), with what the city needs beside it.</summary>
/// <param name="Map">The model, with the focus asked for.</param>
/// <param name="Hidden">
/// The blocks someone hid, even where the Hidden tray is not answered: none stands in the city.
/// </param>
/// <param name="Scope">What the person sees, so a ghost shows only to people who see its block.</param>
/// <param name="CityPinned">The blocks pinned to their lots in the city, from the catalog.</param>
/// <param name="Rebuild">Builds the same model again with another focus, from the same data.</param>
internal sealed record TopologyModel(
    TopologyResponse Map,
    IReadOnlySet<string> Hidden,
    ReadScope Scope,
    Func<string?, TopologyResponse> Rebuild,
    IReadOnlySet<string> CityPinned);
