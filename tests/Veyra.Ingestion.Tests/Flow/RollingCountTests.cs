using Veyra.Ingestion.Flow;

namespace Veyra.Ingestion.Tests.Flow;

/// <summary>Counts kept in reused slots (ADR 0045).</summary>
public sealed class RollingCountTests
{
    private static readonly DateTimeOffset _start = new(2026, 11, 30, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Sum_LastSlots_AddsOnlyThoseStillInTheWindow()
    {
        var count = new RollingCount(10, TimeSpan.FromSeconds(1));
        count.Add(_start, 3);
        count.Add(_start.AddSeconds(5), 4);

        Assert.Equal(7, count.Sum(_start.AddSeconds(5), 10));
        Assert.Equal(4, count.Sum(_start.AddSeconds(5), 1));
        Assert.Equal(4, count.Sum(_start.AddSeconds(12), 10));
    }

    [Fact]
    public void Add_SlotReusedAfterAWholeTurn_StartsFromZero()
    {
        var count = new RollingCount(10, TimeSpan.FromSeconds(1));
        count.Add(_start, 3);

        count.Add(_start.AddSeconds(10), 2);

        Assert.Equal(2, count.Sum(_start.AddSeconds(10), 10));
    }
}
