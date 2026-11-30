namespace Veyra.Query.Metrics.Api;

/// <summary>One program on a host: its processes added up (VEY-107, ADR 0040).</summary>
/// <param name="Name">The program's executable name, such as <c>sqlservr.exe</c>.</param>
/// <param name="MemoryBytes">The memory it uses now, in bytes; null when it did not send in the last five minutes.</param>
/// <param name="PeakMemoryBytes">The most it used in the range, in bytes.</param>
/// <param name="MemoryChangeBytes">How much its memory grew in the range, from its first to its latest point.</param>
/// <param name="CpuRatio">Its share of the host's CPUs in the last five minutes, from 0 to 1.</param>
/// <param name="Processes">How many processes of it run now.</param>
/// <param name="Memory">Its memory over the range, in bytes.</param>
/// <param name="Cpu">Its share of the host's CPUs over the range.</param>
public sealed record HostProgramResponse(
    string Name,
    double? MemoryBytes,
    double? PeakMemoryBytes,
    double? MemoryChangeBytes,
    double? CpuRatio,
    int? Processes,
    ChartLineResponse Memory,
    ChartLineResponse Cpu);
