namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// How a save of the topology catalog ended (ADR 0046): saved, refused because the catalog moved on since it was read,
/// or refused because it gives a system the ID of one removed before.
/// </summary>
/// <param name="Before">The catalog as it was, for what changed; set when saved.</param>
/// <param name="Current">The catalog's newer version and who saved it, when the save was made from an older one.</param>
/// <param name="ReusedId">The removed system's ID a new system was given, when that refused it.</param>
internal sealed record TopologyCatalogSave(
    TopologyCatalog? Before,
    TopologyCatalog? Current,
    string? ReusedId)
{
    /// <summary>Whether the catalog was saved.</summary>
    public bool Saved => Before is not null;
}
