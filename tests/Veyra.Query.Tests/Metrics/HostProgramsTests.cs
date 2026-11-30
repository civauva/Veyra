using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Query.Metrics;
using static Veyra.Query.Tests.Metrics.MetricTestData;

namespace Veyra.Query.Tests.Metrics;

/// <summary>The programs on a host: memory and CPU per program, from Veyra's Collector templates (VEY-107, ADR 0040).</summary>
public class HostProgramsTests
{
    // 12:04:20 UTC: the last five one-minute buckets are 12:00 to 12:04, with 11:59 as their baseline.
    private static readonly DateTimeOffset _now = new(2026, 11, 10, 12, 4, 20, TimeSpan.Zero);
    private static readonly DateTimeOffset _baseline = new(2026, 11, 10, 11, 59, 0, TimeSpan.Zero);

    private readonly FakeMetricSearch _store = new();

    [Fact]
    public async Task HostAsync_Programs_ListsTheBiggestFirstWithCpuProcessesAndGrowth()
    {
        AddCpu("user", 1, "0");
        AddCpu("user", 1, "1");
        AddProgram("sqlservr.exe", _ => 14e9, cpuPerSecond: 0.24, processes: 1);
        AddProgram("chrome.exe", minute => 3e9 + (minute * 0.5e9), cpuPerSecond: 0.2, processes: 31);
        AddProgram("devenv.exe", _ => 3e9, cpuPerSecond: 0.1, processes: 1);

        var programs = (await Builder().HostAsync(
            "web-01",
            "1h",
            ReadScope.Everything,
            CancellationToken.None))!.Programs!;

        Assert.Equal(["sqlservr.exe", "chrome.exe", "devenv.exe"], programs.Programs.Select(program => program.Name));
        var chrome = programs.Programs[1];
        Assert.Equal((5.5e9, 2.5e9, 31), (chrome.MemoryBytes, chrome.MemoryChangeBytes, chrome.Processes));
        Assert.Equal(5.5e9, chrome.PeakMemoryBytes);

        // Two CPUs: 0.2 CPU seconds a second is a tenth of the host.
        Assert.Equal(0.1, chrome.CpuRatio!.Value, 6);
        Assert.Equal(0.12, programs.Programs[0].CpuRatio!.Value, 6);
        Assert.Equal((0, (double?)null), (programs.OthersCount, programs.OthersMemoryBytes));
        Assert.Equal(60, chrome.Memory.Points.Count);
        Assert.Equal(5.5e9, chrome.Memory.Latest);
    }

    [Fact]
    public async Task HostAsync_MoreProgramsThanShown_KeepsTheBiggestAndAddsUpTheRest()
    {
        for (var index = 0; index < HostProgramView.Shown + 3; index++)
        {
            var memory = (index + 1) * 100e6;
            AddProgram($"program-{index:D2}", _ => memory, cpuPerSecond: 0, processes: 1);
        }

        var programs = (await Builder().HostAsync(
            "web-01",
            "1h",
            ReadScope.Everything,
            CancellationToken.None))!.Programs!;

        Assert.Equal(HostProgramView.Shown, programs.Programs.Count);
        Assert.Equal("program-22", programs.Programs[0].Name);
        Assert.Equal(3, programs.OthersCount);
        Assert.Equal(600e6, programs.OthersMemoryBytes);
    }

    [Fact]
    public async Task HostAsync_ProgramOfAnotherHost_IsNotListed()
    {
        AddProgram("sqlservr.exe", _ => 14e9, cpuPerSecond: 0.1, processes: 1, host: "db-02");
        AddCpu("user", 1, "0");

        var view = (await Builder().HostAsync("web-01", "1h", ReadScope.Everything, CancellationToken.None))!;

        Assert.Null(view.Programs);
    }

    [Fact]
    public async Task HostAsync_OnlyPrograms_StillAnswersTheHost()
    {
        AddProgram("sqlservr.exe", _ => 14e9, cpuPerSecond: 0.1, processes: 1);

        var view = await Builder().HostAsync("web-01", "1h", ReadScope.Everything, CancellationToken.None);

        Assert.NotNull(view);
        Assert.Equal("sqlservr.exe", Assert.Single(view.Programs!.Programs).Name);
        Assert.Null(view.Programs.Programs[0].CpuRatio);
    }

    private MetricViewBuilder Builder() => new(_store, new FakeTimeProvider(_now));

    private void AddCpu(string state, double perSecond, string cpu)
    {
        var series = _store.Add(HostSeries("system.cpu.time", MetricKind.Sum, true, _now, ("cpu", cpu), ("state", state)));

        for (var minute = 0; minute <= 5; minute++)
        {
            _store.Point(series, _baseline.AddMinutes(minute), perSecond * 60 * minute);
        }
    }

    // The three series of one program as the templates send them: no service, the host, and its executable name.
    private void AddProgram(
        string name,
        Func<int, double> memory,
        double cpuPerSecond,
        int processes,
        string host = "web-01")
    {
        MetricSeries Program(string metric, bool monotonic) => _store.Add(
            HostSeries(metric, MetricKind.Sum, monotonic, _now) with
            {
                HostName = host,
                ResourceAttributes = new Dictionary<string, string>
                {
                    ["host.name"] = host,
                    ["process.executable.name"] = name,
                },
            });

        var memorySeries = Program("program.memory.usage", false);
        var cpuSeries = Program("program.cpu.time", true);
        var countSeries = Program("program.count", false);

        for (var minute = 0; minute <= 5; minute++)
        {
            var bucket = _baseline.AddMinutes(minute);
            _store.Point(memorySeries, bucket, memory(minute));
            _store.Point(cpuSeries, bucket, 1_000 + (cpuPerSecond * 60 * minute));
            _store.Point(countSeries, bucket, processes);
        }
    }
}
