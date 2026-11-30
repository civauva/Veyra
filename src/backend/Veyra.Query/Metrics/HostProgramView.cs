using Veyra.Core.Metrics;
using Veyra.Query.Metrics.Api;

namespace Veyra.Query.Metrics;

/// <summary>
/// Reads the programs on a host from Veyra's Collector templates (VEY-107, ADR 0040): each program's processes added
/// up under its executable name, as <c>program.memory.usage</c>, <c>program.cpu.time</c>, and <c>program.count</c>.
/// </summary>
internal static class HostProgramView
{
    /// <summary>
    /// The most programs shown, those using most memory first; the rest are added up. The Collector already leaves out
    /// programs under 30 MiB, so this keeps the screen to the programs that matter.
    /// </summary>
    public const int Shown = 20;

    /// <summary>Builds the host's programs.</summary>
    /// <param name="window">The programs' series over the chosen window.</param>
    /// <param name="recent">The same series over the last five minutes.</param>
    /// <param name="cpus">How many CPUs the host has, or null when unknown.</param>
    /// <returns>The programs, or null when the host sent none.</returns>
    public static HostProgramsResponse? Programs(SeriesData window, SeriesData recent, int? cpus)
    {
        ArgumentNullException.ThrowIfNull(window);
        ArgumentNullException.ThrowIfNull(recent);

        var names = window.Series.Concat(recent.Series)
            .Select(Name)
            .Where(name => name is not null)
            .Cast<string>()
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (names.Count == 0)
        {
            return null;
        }

        var programs = names
            .Select(name => Program(
                name,
                window.Where(series => Name(series) == name),
                recent.Where(series => Name(series) == name),
                cpus))
            .OrderByDescending(program => program.MemoryBytes ?? -1)
            .ThenBy(program => program.Name, StringComparer.Ordinal)
            .ToList();
        var others = programs.Skip(Shown).ToList();
        var othersMemory = others.Where(program => program.MemoryBytes is not null).ToList();

        return new HostProgramsResponse(
            programs.Take(Shown).ToList(),
            others.Count,
            othersMemory.Count == 0 ? null : othersMemory.Sum(program => program.MemoryBytes!.Value));
    }

    private static HostProgramResponse Program(string name, SeriesData window, SeriesData recent, int? cpus)
    {
        var memory = window.Levels(window.Named(MetricNames.ProgramMemory));
        var inside = memory.Where(pair => pair.Key >= window.Window.Start).OrderBy(pair => pair.Key).ToList();
        var cpu = Share(window, cpus);
        var count = recent.Latest(recent.Levels(recent.Named(MetricNames.ProgramCount)));

        return new HostProgramResponse(
            name,
            recent.Latest(recent.Levels(recent.Named(MetricNames.ProgramMemory))),
            inside.Count == 0 ? null : inside.Max(pair => pair.Value),
            inside.Count == 0 ? null : inside[^1].Value - inside[0].Value,
            recent.Average(Share(recent, cpus)),
            count is { } processes ? (int)Math.Round(processes) : null,
            window.Window.Line("memory", memory),
            window.Window.Line("cpu", cpu));
    }

    // CPU seconds a second, over the host's CPUs: the share of the whole machine. Unknown without the host's CPUs.
    private static Dictionary<DateTimeOffset, double> Share(SeriesData data, int? cpus) =>
        cpus is { } count && count > 0
            ? data.Rates(data.Named(MetricNames.ProgramCpuTime))
                .ToDictionary(pair => pair.Key, pair => pair.Value / count)
            : [];

    private static string? Name(MetricSeries series) =>
        series.ResourceAttributes.GetValueOrDefault(MetricNames.ProgramName);
}
