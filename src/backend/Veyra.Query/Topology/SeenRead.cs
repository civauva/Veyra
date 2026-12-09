namespace Veyra.Query.Topology;

/// <summary>What the map remembers of the blocks it has seen (ADR 0074).</summary>
/// <param name="Blocks">The blocks seen in the last 7 days, those drawn now, and those with a place.</param>
/// <param name="Since">The earliest first sighting remembered, or null before any.</param>
internal sealed record SeenRead(IReadOnlyList<SeenBlock> Blocks, DateTimeOffset? Since);
