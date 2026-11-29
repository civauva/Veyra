using Veyra.Core.Activity;
using Veyra.Query.Blocking;

namespace Veyra.Query.Tests.Blocking;

/// <summary>
/// The Blocking tab joins the live view's reads into episodes. The agent reads the live view every 30 seconds by
/// default, and an Admin can set 10 to 60 (VEY-96), so the same head blocker in reads that far apart is one episode.
/// </summary>
public class BlockingEpisodesTests
{
    private static readonly DateTimeOffset _start = new(2026, 11, 28, 9, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData(10)]
    [InlineData(30)]
    [InlineData(60)]
    public void Episodes_SameHeadInEveryRead_IsOneEpisode(int seconds)
    {
        var rows = Enumerable.Range(0, 5)
            .SelectMany(read => Read(_start.AddSeconds(read * (seconds + 2))))
            .ToList();

        var episode = Assert.Single(BlockingViewBuilder.Episodes(rows));

        Assert.Equal(_start, episode.Start);
    }

    [Fact]
    public void Episodes_SameHeadTwoMinutesApart_IsTwoEpisodes()
    {
        var rows = Read(_start).Concat(Read(_start.AddMinutes(2))).ToList();

        Assert.Equal(2, BlockingViewBuilder.Episodes(rows).Count);
    }

    // One read in which session 51 holds a row that session 64 waits for.
    private static IEnumerable<SessionSample> Read(DateTimeOffset at) =>
    [
        Session(at, 51, blockedBy: 0, blocking: true),
        Session(at, 64, blockedBy: 51, blocking: false),
    ];

    private static SessionSample Session(DateTimeOffset at, int id, int blockedBy, bool blocking) =>
        new(
            "microsoft.sql_server sql-prod-01",
            "production",
            at,
            id,
            blockedBy > 0 ? "suspended" : "",
            blockedBy > 0 ? "running" : "sleeping",
            blockedBy > 0 ? "UPDATE" : "",
            "shop",
            "Shop.Api",
            "web-01",
            "shop_app",
            blockedBy,
            blockedBy > 0 ? "LCK_M_U" : "",
            blockedBy > 0 ? 5_000 : 0,
            "",
            blockedBy > 0 ? 5_000 : 0,
            0,
            0,
            0,
            0,
            0,
            0,
            false,
            60_000,
            1,
            1,
            2,
            0,
            0,
            "",
            "",
            0,
            60,
            "UPDATE dbo.Orders SET Status = @status WHERE Id = @id",
            blockedBy > 0,
            blocking);
}
