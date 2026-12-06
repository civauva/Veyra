using Veyra.Query.Metrics;
using Veyra.Query.Metrics.Api;

namespace Veyra.Query.Tests.Metrics;

/// <summary>What the Simple view of a host's page is sent (ADR 0058): its short list of programs.</summary>
public sealed class HostViewSimpleTests
{
    [Fact]
    public void Simple_TwentyPrograms_KeepsTheFiveBiggestAndCountsTheRestWithTheOthers()
    {
        var programs = Enumerable.Range(1, 20).Select(index => Program($"p{index}", 21 - index)).ToList();

        var simple = HostView.Simple(Response(new HostProgramsResponse(programs, 3, 6)));

        Assert.NotNull(simple.Programs);
        Assert.Equal(["p1", "p2", "p3", "p4", "p5"], simple.Programs.Programs.Select(program => program.Name));
        Assert.Equal(18, simple.Programs.OthersCount);
        Assert.Equal(6 + Enumerable.Range(6, 15).Sum(index => 21 - index), simple.Programs.OthersMemoryBytes);
    }

    [Fact]
    public void Simple_FewPrograms_KeepsThemAndTheOthers()
    {
        var simple = HostView.Simple(Response(new HostProgramsResponse([Program("only", 1)], 0, null)));

        Assert.NotNull(simple.Programs);
        Assert.Single(simple.Programs.Programs);
        Assert.Equal(0, simple.Programs.OthersCount);
        Assert.Null(simple.Programs.OthersMemoryBytes);
    }

    [Fact]
    public void Simple_NoPrograms_StaysWithout()
    {
        var simple = HostView.Simple(Response(null));

        Assert.Null(simple.Programs);
    }

    private static HostProgramResponse Program(string name, double memory)
    {
        var line = new ChartLineResponse("memory", null, []);

        return new HostProgramResponse(name, memory, memory, 0, 0.1, 1, line, line);
    }

    private static HostMetricsResponse Response(HostProgramsResponse? programs)
    {
        var line = new ChartLineResponse("cpu", null, []);
        var card = new HostCardResponse("web-1", null, null, null, null, DateTimeOffset.UnixEpoch, null, null, null, null, null, line);

        return new HostMetricsResponse(card, "1h", 60, [], [], [], [], [], []) { Programs = programs };
    }
}
