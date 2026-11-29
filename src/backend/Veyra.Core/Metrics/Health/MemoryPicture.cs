namespace Veyra.Core.Metrics.Health;

/// <summary>
/// What Veyra saw of a database server's machine and memory over a period, for a low-memory alert's page (VEY-106):
/// enough to tell a passing moment from a machine that is short of memory, and what to change.
/// </summary>
/// <param name="MachineBytes">The machine's memory, or <see langword="null"/> when not sent.</param>
/// <param name="FreeBytes">The machine's free memory at the end of the period.</param>
/// <param name="FreeLowestBytes">The least free memory in any minute of the period.</param>
/// <param name="TargetBytes">The memory SQL Server aims for at the end of the period.</param>
/// <param name="TargetLowestBytes">The lowest it aimed for in any minute: it shrinks when the machine signals.</param>
/// <param name="CommittedBytes">The memory SQL Server holds at the end of the period.</param>
/// <param name="FlagMinutes">The minutes in which the operating system signalled low memory.</param>
/// <param name="FlagTimes">How many separate times the signal came on.</param>
/// <param name="LongestMinutes">The most minutes in a row it stayed on.</param>
/// <param name="MaxServerMemoryMegabytes">
/// SQL Server's max server memory setting, or <see langword="null"/> when no configuration snapshot was read.
/// </param>
public sealed record MemoryPicture(
    double? MachineBytes,
    double? FreeBytes,
    double? FreeLowestBytes,
    double? TargetBytes,
    double? TargetLowestBytes,
    double? CommittedBytes,
    int FlagMinutes,
    int FlagTimes,
    int LongestMinutes,
    double? MaxServerMemoryMegabytes);
