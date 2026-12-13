namespace Veyra.Query.Topology.Maps;

/// <summary>How a topology map's block stands now (ADR 0078), from the block it is linked to.</summary>
/// <param name="Id">The block's ID on the topology map.</param>
/// <param name="State">
/// <c>ok</c>, <c>warning</c>, or <c>critical</c> from its open alerts; <c>drawn</c> when it is not linked;
/// <c>unseen</c> when its block sent nothing in the range; <c>quiet</c> when it sent nothing for 7 days; <c>hidden</c>
/// when the person may not see it.
/// </param>
/// <param name="Alerts">Its open alerts.</param>
/// <param name="CallsPerSecond">Its requests or calls a second, when it has any.</param>
/// <param name="ErrorRatio">The share of them that failed.</param>
/// <param name="P95Ms">Their 95th percentile.</param>
/// <param name="Label">What the dependency map calls its kind, such as "SQL Server".</param>
/// <param name="Href">Its page, when it has one.</param>
/// <param name="LastSeen">When it was last seen, when it was not seen in the range.</param>
/// <param name="System">The system of the block it stands for, by name, so Group can put blocks in zones by it (ADR 0080).</param>
/// <param name="Host">The host it runs on, or null.</param>
/// <param name="Environment">Its environment, or null.</param>
public sealed record TopologyMapBlockState(
    string Id,
    string State,
    int Alerts = 0,
    double? CallsPerSecond = null,
    double? ErrorRatio = null,
    double? P95Ms = null,
    string? Label = null,
    string? Href = null,
    DateTimeOffset? LastSeen = null,
    string? System = null,
    string? Host = null,
    string? Environment = null);
