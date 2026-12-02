using Veyra.Core.Traces;

namespace Veyra.Core.Tests.Traces;

/// <summary>The trace list's order as the address names it (VEY-165): a column, and a minus for descending.</summary>
public class TraceSortTests
{
    [Theory]
    [InlineData(null, TraceSortKey.Start, true)]
    [InlineData("newest", TraceSortKey.Start, true)]
    [InlineData("worst", TraceSortKey.Status, true)]
    [InlineData("start", TraceSortKey.Start, false)]
    [InlineData("-start", TraceSortKey.Start, true)]
    [InlineData("duration", TraceSortKey.Duration, false)]
    [InlineData("-duration", TraceSortKey.Duration, true)]
    [InlineData("status", TraceSortKey.Status, false)]
    [InlineData("-status", TraceSortKey.Status, true)]
    [InlineData("name", TraceSortKey.Name, false)]
    [InlineData("-name", TraceSortKey.Name, true)]
    [InlineData("service", TraceSortKey.Service, false)]
    [InlineData("-service", TraceSortKey.Service, true)]
    [InlineData("spans", TraceSortKey.Spans, false)]
    [InlineData("-spans", TraceSortKey.Spans, true)]
    public void TryParse_KnownOrder_IsItsColumnAndDirection(string? text, TraceSortKey key, bool descending)
    {
        Assert.True(TraceSort.TryParse(text, out var sort));
        Assert.Equal(new TraceSort(key, descending), sort);
    }

    [Theory]
    [InlineData("")]
    [InlineData("Duration")]
    [InlineData("--start")]
    [InlineData("+start")]
    [InlineData("oldest")]
    [InlineData("-worst")]
    public void TryParse_UnknownOrder_IsRefused(string text)
    {
        Assert.False(TraceSort.TryParse(text, out var sort));
        Assert.Null(sort);
    }

    [Fact]
    public void Value_EveryOrder_ParsesBackToItself()
    {
        foreach (var key in Enum.GetValues<TraceSortKey>())
        {
            foreach (var descending in new[] { false, true })
            {
                var sort = new TraceSort(key, descending);

                Assert.True(TraceSort.TryParse(sort.Value, out var parsed));
                Assert.Equal(sort, parsed);
            }
        }
    }

    [Fact]
    public void Aliases_NewestAndWorst_AreStartAndStatusDescending()
    {
        Assert.Equal("-start", TraceSort.Newest.Value);
        Assert.Equal("-status", TraceSort.Worst.Value);
    }

    [Theory]
    [InlineData(TraceSortKey.Spans, true)]
    [InlineData(TraceSortKey.Start, false)]
    [InlineData(TraceSortKey.Duration, false)]
    [InlineData(TraceSortKey.Status, false)]
    [InlineData(TraceSortKey.Name, false)]
    [InlineData(TraceSortKey.Service, false)]
    public void ReadsNewest_OnlyTheSpanCount_IsOrderedAmongTheNewest(TraceSortKey key, bool newest)
    {
        Assert.Equal(newest, new TraceSort(key, true).ReadsNewest);
    }
}
