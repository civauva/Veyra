using Veyra.Alerting.Advice;

namespace Veyra.Alerting.Tests.Advice;

/// <summary>Where a page of the Advice list ended, as an opaque token (ADR 0067).</summary>
public class AdviceCursorTests
{
    [Fact]
    public void TryDecode_TokenItMade_GivesTheSameCursor()
    {
        var cursor = new AdviceCursor(
            AdviceSort.Impact,
            2,
            0.123456789,
            new DateTimeOffset(2026, 12, 7, 12, 0, 0, 123, TimeSpan.Zero).AddTicks(4567),
            "Tuning:3f2a");

        Assert.True(AdviceCursor.TryDecode(cursor.Encode(), out var read));
        Assert.Equal(cursor, read);
    }

    [Theory]
    [InlineData("")]
    [InlineData("not base64!")]
    [InlineData("MXwxfDB8MA")]
    [InlineData("OXwxfDB8MHxpZA")]
    [InlineData("MHwzfDB8MHxpZA")]
    [InlineData("MHwxfDJ8MHxpZA")]
    public void TryDecode_TokenItDidNotMake_IsRefused(string token)
    {
        Assert.False(AdviceCursor.TryDecode(token, out _));
    }
}
