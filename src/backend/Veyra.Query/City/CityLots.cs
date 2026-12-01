namespace Veyra.Query.City;

/// <summary>
/// Gives each block a lot and keeps it (ADR 0052). A known block keeps its lot, and a new one takes the first free lot
/// of its district. A block that moved takes a lot in its new district, and a block unseen for 7 days frees its lot
/// unless it is pinned. Pure logic, tested without a database.
/// </summary>
internal static class CityLots
{
    /// <summary>How long a block unseen stays as a ghost on its lot.</summary>
    public static readonly TimeSpan Kept = TimeSpan.FromDays(7);

    /// <summary>The lots after a read.</summary>
    /// <param name="existing">The lots as stored.</param>
    /// <param name="seen">The blocks the read found, in the order new ones should take lots.</param>
    /// <param name="now">The time of the read.</param>
    /// <returns>Every lot to keep, by district and lot.</returns>
    public static IReadOnlyList<CityLot> Assign(
        IReadOnlyList<CityLot> existing,
        IReadOnlyList<CityPlacement> seen,
        DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(existing);
        ArgumentNullException.ThrowIfNull(seen);

        var found = seen
            .GroupBy(block => block.NodeId, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.First(), StringComparer.Ordinal);
        var kept = new List<CityLot>();

        foreach (var lot in existing)
        {
            if (found.TryGetValue(lot.NodeId, out var block))
            {
                // A block that moved to another district leaves this lot; it takes a new one below.
                if (block.District == lot.District)
                {
                    kept.Add(lot with { Name = block.Name, Kind = block.Kind, SeenAt = now });
                }
            }
            else if (lot.Pinned || now - lot.SeenAt <= Kept)
            {
                kept.Add(lot);
            }
        }

        var placed = kept.Select(lot => lot.NodeId).ToHashSet(StringComparer.Ordinal);
        var taken = kept
            .GroupBy(lot => lot.District, StringComparer.Ordinal)
            .ToDictionary(
                group => group.Key,
                group => group.Select(lot => lot.Lot).ToHashSet(),
                StringComparer.Ordinal);

        foreach (var block in found.Values.Where(block => !placed.Contains(block.NodeId)))
        {
            if (!taken.TryGetValue(block.District, out var lots))
            {
                lots = [];
                taken[block.District] = lots;
            }

            var free = 0;

            while (lots.Contains(free))
            {
                free++;
            }

            lots.Add(free);
            kept.Add(new CityLot(block.NodeId, block.District, free, block.Name, block.Kind, block.Environment, now));
        }

        return [.. kept.OrderBy(lot => lot.District, StringComparer.Ordinal).ThenBy(lot => lot.Lot)];
    }
}
