namespace Veyra.Query.Metrics.Api;

/// <summary>The programs on a host, those using most memory first (VEY-107, ADR 0040).</summary>
/// <param name="Programs">The programs shown, at most twenty.</param>
/// <param name="OthersCount">How many more programs sent in the range.</param>
/// <param name="OthersMemoryBytes">The memory the others use now, added up; null without any.</param>
public sealed record HostProgramsResponse(
    IReadOnlyList<HostProgramResponse> Programs,
    int OthersCount,
    double? OthersMemoryBytes);
