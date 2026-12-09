namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// What a save changed in the topology catalog, in words, for its audit record (ADR 0041, ADR 0046): the systems
/// added, renamed, and removed by name, and how many connections and blocks changed.
/// </summary>
internal static class TopologyCatalogChanges
{
    /// <summary>Describes what changed between two catalogs.</summary>
    /// <param name="before">The catalog as it was.</param>
    /// <param name="after">The catalog as saved.</param>
    /// <returns>One sentence, such as "Added system Shop; 2 connections added."</returns>
    public static string Describe(TopologyCatalog before, TopologyCatalog after)
    {
        ArgumentNullException.ThrowIfNull(before);
        ArgumentNullException.ThrowIfNull(after);

        var parts = new List<string>();

        // The layout (ADR 0074): said first, as it changes how the whole map is drawn.
        if (before.Layout != after.Layout)
        {
            var named = after.Layout == TopologyLayouts.FixedWithNew ? "fixed, new allowed" : after.Layout;
            parts.Add($"set the map's layout to {named}");
        }
        var old = before.Systems.ToDictionary(system => system.Id, StringComparer.Ordinal);
        var now = after.Systems.ToDictionary(system => system.Id, StringComparer.Ordinal);

        parts.AddRange(after.Systems.Where(system => !old.ContainsKey(system.Id)).Select(system => $"added system {system.Name}"));
        parts.AddRange(
            after.Systems
                .Where(system => old.TryGetValue(system.Id, out var was) && was.Name != system.Name)
                .Select(system => $"renamed system {old[system.Id].Name} to {system.Name}"));
        parts.AddRange(
            after.Systems
                .Where(system => old.TryGetValue(system.Id, out var was) && was.Name == system.Name && was != system)
                .Select(system => $"changed system {system.Name}"));
        parts.AddRange(before.Systems.Where(system => !now.ContainsKey(system.Id)).Select(system => $"removed system {system.Name}"));

        var edgesBefore = before.Edges.ToHashSet();
        var edgesAfter = after.Edges.ToHashSet();
        Count(parts, edgesAfter.Count(edge => !edgesBefore.Contains(edge)), "connection", "added");
        Count(parts, edgesBefore.Count(edge => !edgesAfter.Contains(edge)), "connection", "removed");

        var nodesBefore = before.Nodes.ToDictionary(node => node.Id, StringComparer.Ordinal);
        var changedBlocks = after.Nodes.Count(node => !nodesBefore.TryGetValue(node.Id, out var was) || was != node)
            + before.Nodes.Count(node => after.Nodes.All(other => other.Id != node.Id));
        Count(parts, changedBlocks, "block", "changed");

        // The arrangement (VEY-224): said once, as moving a group moves many places at a time.
        var placesBefore = (before.GroupPlaces ?? []).Cast<object>().Concat(before.BlockPlaces ?? []).ToHashSet();
        var placesAfter = (after.GroupPlaces ?? []).Cast<object>().Concat(after.BlockPlaces ?? []).ToHashSet();

        if (!placesBefore.SetEquals(placesAfter))
        {
            parts.Add("rearranged the map and the city");
        }

        if (parts.Count == 0)
        {
            return "Saved the topology catalog unchanged.";
        }

        var sentence = string.Join("; ", parts);

        return $"{char.ToUpperInvariant(sentence[0])}{sentence[1..]}.";
    }

    private static void Count(List<string> parts, int count, string noun, string verb)
    {
        if (count > 0)
        {
            parts.Add($"{count} {noun}{(count == 1 ? "" : "s")} {verb}");
        }
    }
}
