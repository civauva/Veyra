using System.Buffers.Text;
using System.Text;
using Veyra.Core.Traces;

namespace Veyra.Core.Tests.Traces;

/// <summary>
/// Where the next page of the trace list starts (VEY-165): the last row's keys, tied to the order it was made in, so
/// one order's token never continues another.
/// </summary>
public class TraceListCursorTests
{
    private static readonly TraceListCursor _cursor = new(
        TraceSort.Worst,
        new DateTimeOffset(2026, 11, 9, 8, 30, 15, 123, TimeSpan.Zero).AddTicks(4560),
        new string('a', 32),
        new string('b', 16),
        TimeSpan.FromMicroseconds(1_840_123),
        Failed: true,
        Text: null,
        Spans: 0);

    [Fact]
    public void Encode_ThenTryDecode_IsTheSameCursor()
    {
        Assert.True(TraceListCursor.TryDecode(_cursor.Encode(), _cursor.Sort, out var decoded));
        Assert.Equal(_cursor, decoded);
    }

    [Fact]
    public void Encode_TextAndSpans_SurviveTheRoundTrip()
    {
        var cursor = _cursor with
        {
            Sort = new TraceSort(TraceSortKey.Name, false),
            Text = "GET /api/orders/{id}: ünïcode",
            Spans = 9_214,
        };

        Assert.True(TraceListCursor.TryDecode(cursor.Encode(), cursor.Sort, out var decoded));
        Assert.Equal(cursor, decoded);
    }

    [Fact]
    public void TryDecode_TokenOfAnotherOrder_IsRefused()
    {
        Assert.False(TraceListCursor.TryDecode(_cursor.Encode(), TraceSort.Newest, out var decoded));
        Assert.Null(decoded);
    }

    [Theory]
    [InlineData("")]
    [InlineData("not base64!")]
    [InlineData("e30")]
    public void TryDecode_Garbage_IsRefused(string token)
    {
        Assert.False(TraceListCursor.TryDecode(token, TraceSort.Worst, out var decoded));
        Assert.Null(decoded);
    }

    [Theory]
    [InlineData("-status", "t", "\"AAAA\"")]
    [InlineData("-status", "i", "\"BBBBBBBBBBBBBBBB\"")]
    [InlineData("-status", "s", "-1")]
    [InlineData("-status", "d", "-1")]
    [InlineData("name", "n", "0")]
    [InlineData("-status", "n", "-1")]
    public void TryDecode_KeysOutOfShape_AreRefused(string order, string key, string value)
    {
        // A token of the right shape, with one key out of it: a short trace ID, upper-case hex, a negative time,
        // duration, or count, or no name in an order by name.
        var keys = new Dictionary<string, string>
        {
            ["o"] = $"\"{order}\"",
            ["s"] = "0",
            ["t"] = "\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\"",
            ["i"] = "\"bbbbbbbbbbbbbbbb\"",
            ["d"] = "1",
            ["f"] = "true",
            ["n"] = "0",
        };

        keys[key] = value;

        var json = "{" + string.Join(",", keys.Select(pair => $"\"{pair.Key}\":{pair.Value}")) + "}";
        var token = Base64Url.EncodeToString(Encoding.UTF8.GetBytes(json));
        var sort = order == "name"
            ? new TraceSort(TraceSortKey.Name, false)
            : TraceSort.Worst;

        Assert.False(TraceListCursor.TryDecode(token, sort, out var decoded));
        Assert.Null(decoded);
    }
}
