using Veyra.Core.Security;
using Veyra.Query.Blocking.Api;
using Veyra.Query.Queries.Api;
using Veyra.Query.Sensitive;
using Veyra.Query.Server.Api;
using Veyra.Query.Systems.Api;

namespace Veyra.Query.Tests.Sensitive;

/// <summary>What a person whose teams hide SQL text gets on a database server's screens (ADR 0047).</summary>
public class DatabaseMasksTests
{
    private const string _hidden = "hidden for your teams";

    private static readonly DateTimeOffset _at = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    private static readonly CallerAccess _noSql = CallerAccess.Everything with { IsAdmin = false, ShowSqlText = false };

    [Fact]
    public void QueriesHide_SqlTextHidden_MasksTheTextAndKeepsTheName()
    {
        var row = Row("UPDATE Orders SET Paid = 1 WHERE Code = 'x'");
        var queries = new QueriesResponse("1h", [row], 0, 0, []) { Busiest = row };

        var masked = DatabaseMasks.Hide(queries, _noSql);

        Assert.Equal((_hidden, "Update of Orders"), (masked.Statements[0].Text, masked.Statements[0].Name));
        Assert.Equal(_hidden, masked.Busiest!.Text);
    }

    [Fact]
    public void QueriesHide_SqlTextShown_KeepsTheSameAnswer()
    {
        var queries = new QueriesResponse("1h", [Row("SELECT 1")], 0, 0, []);

        Assert.Same(queries, DatabaseMasks.Hide(queries, CallerAccess.Everything));
    }

    [Fact]
    public void BlockingHide_SqlTextHidden_MasksTheHeadsAndTheDeadlockedStatements()
    {
        var blocking = new BlockingResponse(
            "1h",
            [
                new EpisodeResponse(
                    _at,
                    _at,
                    51,
                    "ShopApi",
                    "web-01",
                    false,
                    "Update of Orders",
                    "UPDATE Orders",
                    1,
                    4,
                    [],
                    string.Empty),
            ],
            [
                new DeadlockResponse(
                    "d1",
                    _at,
                    "ShopApi was chosen.",
                    [
                        new DeadlockProcessResponse(
                            "p1",
                            51,
                            "ShopApi",
                            "web-01",
                            "shop",
                            "Shop",
                            true,
                            string.Empty,
                            "Update",
                            "UPDATE"),
                    ],
                    []),
            ]);

        var masked = DatabaseMasks.Hide(blocking, _noSql);

        Assert.Equal(_hidden, masked.Episodes[0].HeadText);
        Assert.Equal(_hidden, masked.Deadlocks[0].Processes[0].Text);
        Assert.Equal("ShopApi was chosen.", masked.Deadlocks[0].Summary);
    }

    [Fact]
    public void JobsAndEventsHide_SqlTextHidden_MaskSqlServersMessages()
    {
        var jobs = new JobsResponse(
            [
                new JobResponse(
                    "Nightly",
                    true,
                    _at,
                    30,
                    null,
                    null,
                    false,
                    null,
                    [
                        new JobRunResponse(
                            _at,
                            false,
                            30,
                            "DELETE failed",
                            [new JobStepResponse(1, "Purge", false, 30, "DELETE")]),
                    ]),
            ],
            HiddenRowsResponse.None,
            1);
        IReadOnlyList<EventResponse> events =
        [
            new EventResponse(
                _at,
                "error_reported",
                "caution",
                "Error 50000.",
                50000,
                16,
                string.Empty,
                "UPDATE failed"),
        ];

        var maskedJobs = DatabaseMasks.Hide(jobs, _noSql);
        var maskedEvents = DatabaseMasks.Hide(events, _noSql);

        Assert.Equal(_hidden, maskedJobs.Jobs[0].Runs[0].Message);
        Assert.Equal(_hidden, maskedJobs.Jobs[0].Runs[0].Steps[0].Message);
        Assert.Equal((_hidden, "Error 50000."), (maskedEvents[0].Message, maskedEvents[0].Words));
    }

    private static QueryRowResponse Row(string text) => new(
        "0xQ1",
        "Shop",
        "Update of Orders",
        text,
        1,
        1,
        1,
        1,
        1,
        1,
        [],
        false);
}
