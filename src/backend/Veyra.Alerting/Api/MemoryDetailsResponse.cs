using System.Globalization;
using Veyra.Core.Metrics.Health;

namespace Veyra.Alerting.Api;

/// <summary>
/// What Veyra saw of a database server's machine and memory over the last day of a low-memory alert (VEY-106), with
/// a max server memory to set when the setting leaves the machine too little.
/// </summary>
/// <param name="MachineBytes">The machine's memory, or <see langword="null"/> when not sent.</param>
/// <param name="FreeBytes">The machine's free memory now, or when the alert resolved.</param>
/// <param name="FreeLowestBytes">The least free memory in any minute of the day.</param>
/// <param name="TargetBytes">The memory SQL Server aims for now.</param>
/// <param name="TargetLowestBytes">The lowest it aimed for: it shrinks when the machine signals low memory.</param>
/// <param name="CommittedBytes">The memory SQL Server holds now.</param>
/// <param name="FlagMinutes">The minutes of the day in which the machine signalled low memory.</param>
/// <param name="FlagTimes">How many separate times the signal came on.</param>
/// <param name="LongestMinutes">The most minutes in a row it stayed on.</param>
/// <param name="MaxServerMemoryMegabytes">
/// SQL Server's max server memory, or <see langword="null"/> when it is not set (SQL Server's default lets it take all
/// of the machine's memory) or was not read.
/// </param>
/// <param name="MaxServerMemoryRead">Whether the setting was read at all.</param>
/// <param name="SuggestedMaxMegabytes">
/// The max server memory to set, leaving the operating system the larger of 4 GB and a tenth of the machine; or
/// <see langword="null"/> when the setting already leaves that, or the machine's memory is not known.
/// </param>
/// <param name="Script">The statements that set the suggestion, or <see langword="null"/> without one.</param>
public sealed record MemoryDetailsResponse(
    double? MachineBytes,
    double? FreeBytes,
    double? FreeLowestBytes,
    double? TargetBytes,
    double? TargetLowestBytes,
    double? CommittedBytes,
    int FlagMinutes,
    int FlagTimes,
    int LongestMinutes,
    double? MaxServerMemoryMegabytes,
    bool MaxServerMemoryRead,
    int? SuggestedMaxMegabytes,
    string? Script)
{
    // SQL Server's default max server memory: no limit.
    private const double _unlimited = 2_147_483_647;

    private const double _megabyte = 1024d * 1024;

    /// <summary>Words the picture and works out the suggestion.</summary>
    /// <param name="picture">What Veyra saw.</param>
    /// <returns>The details.</returns>
    public static MemoryDetailsResponse From(MemoryPicture picture)
    {
        ArgumentNullException.ThrowIfNull(picture);

        var set = picture.MaxServerMemoryMegabytes is { } max && max < _unlimited ? max : (double?)null;
        int? suggested = null;

        if (picture.MachineBytes is { } machine && picture.MaxServerMemoryMegabytes is not null)
        {
            // Leave the operating system the larger of 4 GB and a tenth, in whole gigabytes.
            var machineMegabytes = machine / _megabyte;
            var leave = Math.Max(4_096, machineMegabytes / 10);
            var room = (int)Math.Floor((machineMegabytes - leave) / 1_024) * 1_024;

            suggested = room > 0 && (set is null || set > room) ? room : null;
        }

        var script = suggested is { } megabytes
            ? string.Create(
                CultureInfo.InvariantCulture,
                $"""
                EXEC sys.sp_configure N'show advanced options', 1;
                RECONFIGURE;
                EXEC sys.sp_configure N'max server memory (MB)', {megabytes};
                RECONFIGURE;
                """)
            : null;

        return new MemoryDetailsResponse(
            picture.MachineBytes,
            picture.FreeBytes,
            picture.FreeLowestBytes,
            picture.TargetBytes,
            picture.TargetLowestBytes,
            picture.CommittedBytes,
            picture.FlagMinutes,
            picture.FlagTimes,
            picture.LongestMinutes,
            set,
            picture.MaxServerMemoryMegabytes is not null,
            suggested,
            script);
    }
}
