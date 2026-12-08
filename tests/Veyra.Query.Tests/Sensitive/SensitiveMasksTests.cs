using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Query.Incidents.Api;
using Veyra.Query.Logs;
using Veyra.Query.Sensitive;
using Veyra.Query.Traces;
using Veyra.Query.Traces.Api;

namespace Veyra.Query.Tests.Sensitive;

/// <summary>
/// What a person whose teams hide a kind of sensitive data gets in logs, traces, and an incident's context (ADR 0047).
/// </summary>
public class SensitiveMasksTests
{
    private const string _hidden = "hidden for your teams";

    private static readonly DateTimeOffset _at = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void LogHide_EverythingShown_KeepsTheSameRecord()
    {
        var entry = Entry();

        Assert.Same(entry, LogMasks.Hide(entry, CallerAccess.Everything));
    }

    [Fact]
    public void LogHide_BodiesAndDetailsHidden_MasksTheBodyAndKeepsTheIdentityKeys()
    {
        var masked = LogMasks.Hide(Entry(), Access(sql: true, bodies: false, details: false));

        Assert.Equal(_hidden, masked.Body);
        Assert.True(masked.AttributesHidden);
        Assert.Equal(["http.route"], masked.Attributes.Keys);
        Assert.Equal(["service.name"], masked.ResourceAttributes.Keys);
    }

    [Fact]
    public void LogHide_OnlyDetailsHidden_KeepsTheBody()
    {
        var masked = LogMasks.Hide(Entry(), Access(sql: true, bodies: true, details: false));

        Assert.Equal("card declined", masked.Body);
        Assert.True(masked.AttributesHidden);
    }

    [Fact]
    public void Details_SqlTextHiddenButDetailsShown_MasksTheStatementAttributesOnly()
    {
        var attributes = new Dictionary<string, string>
        {
            ["db.query.text"] = "SELECT * FROM Orders",
            ["db.statement"] = "SELECT 1",
            ["user.id"] = "42",
        };

        var masked = TraceMasks.Details(attributes, Access(sql: false, bodies: true, details: true));

        Assert.Equal(
            [("db.query.text", _hidden), ("db.statement", _hidden), ("user.id", "42")],
            masked.Select(pair => (pair.Key, pair.Value)));
    }

    [Fact]
    public void TraceHide_EverythingHidden_MasksNamesMessagesAttributesAndTheRepeatsStatement()
    {
        var spans = TraceSpans();
        var trace = TraceView.Build("t1", spans, errorsOnly: false);

        var masked = TraceMasks.Hide(trace, spans, Access(sql: false, bodies: false, details: false));

        var statement = masked.Spans.Single(span => span.SpanId == "s1");
        Assert.Equal("mssql query", statement.Name);
        Assert.Equal(_hidden, statement.StatusMessage);
        Assert.True(statement.AttributesHidden);
        Assert.Equal(["db.system.name"], statement.Attributes.Keys);
        Assert.Equal(["exception.type"], statement.Events[0].Attributes.Keys);
        Assert.Equal(_hidden, Assert.Single(masked.Summary.Repeats).Statement);
        Assert.DoesNotContain(masked.Spans, span => span.Name.Contains("Secret", StringComparison.Ordinal));
    }

    [Fact]
    public void TraceHide_BodiesHidden_DropsTheDiagnosisReadFromTheMessages()
    {
        var spans = TraceSpans();
        var built = TraceView.Build("t1", spans, errorsOnly: false);
        var trace = built with
        {
            Summary = built.Summary with
            {
                Diagnosis = new TraceDiagnosisResponse("sql-command-timeout", "H", "M", ["F"], "s1"),
            },
        };

        var hidden = TraceMasks.Hide(trace, spans, Access(sql: true, bodies: false, details: true));
        var shown = TraceMasks.Hide(trace, spans, Access(sql: false, bodies: true, details: true));

        Assert.Null(hidden.Summary.Diagnosis);
        Assert.Equal("sql-command-timeout", shown.Summary.Diagnosis?.Id);
    }

    [Fact]
    public void TraceHide_RepeatWithASummary_KeepsTheSummary()
    {
        var spans = TraceSpans(summary: "SELECT Lines");
        var trace = TraceView.Build("t1", spans, errorsOnly: false);

        var masked = TraceMasks.Hide(trace, spans, Access(sql: false, bodies: true, details: true));

        Assert.Equal("SELECT Lines", Assert.Single(masked.Summary.Repeats).Statement);
    }

    [Fact]
    public void RouteCallsHide_SqlTextHidden_MasksStatementsNotSummariesOrHosts()
    {
        var calls = new RouteCalls(
            10,
            [
                Call(RouteCallKind.Database, "SELECT Secret FROM Orders", summarized: false),
                Call(RouteCallKind.Database, "SELECT Orders", summarized: true),
                Call(RouteCallKind.Http, "psp.example.com", summarized: false),
            ]);

        var masked = TraceMasks.Hide(calls, Access(sql: false, bodies: true, details: true));

        Assert.Equal([_hidden, "SELECT Orders", "psp.example.com"], masked.Calls.Select(call => call.Target));
    }

    [Fact]
    public void CauseHide_StatementNamedSpanWithoutMessage_AnswersItsPlainName()
    {
        var cause = new TraceFailure("shop", "SELECT Secret", "SELECT Secret", "mssql query");

        var masked = TraceMasks.Hide(cause, Access(sql: false, bodies: true, details: true));

        Assert.Equal(("mssql query", "mssql query"), (masked.SpanName, masked.Message));
    }

    [Fact]
    public void CauseHide_BodiesHidden_MasksTheMessage()
    {
        var cause = new TraceFailure("shop", "pay", "Card 4111 declined", "pay");

        var masked = TraceMasks.Hide(cause, Access(sql: true, bodies: false, details: true));

        Assert.Equal(("pay", _hidden), (masked.SpanName, masked.Message));
    }

    [Fact]
    public void IncidentHide_EverythingHidden_MasksTheExceptionTimelineAndPath()
    {
        var block = new IncidentBlockResponse("service", "shop", null, "service:production:shop");
        var context = new IncidentContextResponse(
            _at,
            _at,
            new ExecutionPathResponse(
                "job",
                null,
                "Nightly",
                [new ExecutionStepResponse("Back up", null, 1, "error", "DELETE")]),
            new ObservedExceptionResponse("TimeoutException", "Card declined", "at Pay()", "shop", null, "logs"),
            [
                new IncidentSignalResponse(_at, "first-error", block, "First error of shop", "Card declined"),
                new IncidentSignalResponse(_at, "config-change", block, "max memory changed", "1 → 2"),
            ],
            [],
            new IncidentLogsResponse([Entry()], "service:shop", 1),
            []);

        var masked = IncidentMasks.Hide(context, Access(sql: false, bodies: false, details: false));

        Assert.Equal(_hidden, masked.ExecutionPath!.Steps[0].Detail);
        Assert.Equal((_hidden, _hidden), (masked.Exception!.Message, masked.Exception.StackTrace));
        Assert.Equal([_hidden, "1 → 2"], masked.Timeline.Select(signal => signal.Detail));
        Assert.Equal(_hidden, masked.Logs.Items[0].Body);
    }

    [Fact]
    public void IncidentHide_SqlAgentPathWithSqlTextHidden_MasksTheStepsEvenWithBodiesShown()
    {
        var path = new ExecutionPathResponse(
            "job",
            null,
            "Nightly",
            [new ExecutionStepResponse("Back up", null, 1, "error", "DELETE")]);
        var logs = new IncidentLogsResponse([], string.Empty, null);
        var context = new IncidentContextResponse(_at, _at, path, null, [], [], logs, []);

        var masked = IncidentMasks.Hide(context, Access(sql: false, bodies: true, details: true));

        Assert.Equal(_hidden, masked.ExecutionPath!.Steps[0].Detail);
    }

    [Theory]
    [InlineData("declined", null, null, "bodies")]
    [InlineData(null, "\"card declined\"", null, "bodies")]
    [InlineData(null, "stack:Pay", null, "details")]
    [InlineData(null, "user.id:42", null, "details")]
    [InlineData(null, null, "url.full:x", "details")]
    [InlineData(null, "http.route:/pay service:shop", "http.route:/pay", null)]
    public void TryBuild_HiddenKinds_RefuseSearchesThroughThem(
        string? text,
        string? q,
        string? attribute,
        string? refused)
    {
        var filters = new LogFilterParameters(
            null,
            null,
            text,
            null,
            null,
            null,
            attribute is null ? null : [attribute],
            null,
            null,
            q,
            false);

        var problem = LogRequests.TryBuild(
            filters,
            _at.AddHours(-1),
            _at,
            Access(sql: false, bodies: false, details: false),
            out _);

        Assert.Equal(
            refused switch
            {
                "bodies" => SensitiveData.BodiesProblem,
                "details" => SensitiveData.DetailsProblem,
                _ => null,
            },
            problem?.Title);
    }

    [Theory]
    [InlineData("db.query.text:SELECT")]
    [InlineData("db.statement:SELECT")]
    public void TryBuild_SqlTextHidden_RefusesFilteringByTheStatement(string attribute)
    {
        var filters = new LogFilterParameters(null, null, null, null, null, null, [attribute], null, null, null, false);

        var problem = LogRequests.TryBuild(
            filters,
            _at.AddHours(-1),
            _at,
            Access(sql: false, bodies: true, details: true),
            out _);

        Assert.Equal(SensitiveData.SqlProblem, problem?.Title);
    }

    [Fact]
    public void TryBuild_Admin_SearchesWordsAndDetails()
    {
        var filters = new LogFilterParameters(
            null,
            null,
            "declined",
            null,
            null,
            null,
            ["user.id:42"],
            null,
            null,
            "stack:Pay",
            false);

        Assert.Null(LogRequests.TryBuild(filters, _at.AddHours(-1), _at, CallerAccess.Everything, out var query));
        Assert.Equal("declined", query!.Text);
    }

    private static CallerAccess Access(bool sql, bool bodies, bool details) => CallerAccess.Everything with
    {
        IsAdmin = false,
        ShowSqlText = sql,
        ShowLogBodies = bodies,
        ShowRequestDetails = details,
    };

    private static LogEntryResponse Entry() => new(
        1,
        _at,
        _at,
        LogSeverity.Error,
        "Error",
        "card declined",
        "shop",
        "production",
        "web-01",
        null,
        null,
        new Dictionary<string, string> { ["http.route"] = "/pay", ["user.id"] = "42" },
        new Dictionary<string, string> { ["service.name"] = "shop", ["process.command_line"] = "shop --key" });

    private static RouteCall Call(RouteCallKind kind, string target, bool summarized) => new(
        "/orders",
        "GET",
        kind,
        target,
        10,
        10,
        10,
        1,
        TimeSpan.FromMilliseconds(10),
        TimeSpan.FromMilliseconds(1),
        summarized);

    // A request, a failed statement span named after its statement with an exception, and ten runs of another under it.
    private static List<Span> TraceSpans(string? summary = null)
    {
        var request = Span("r", null, "GET /orders", new Dictionary<string, string>());
        var failed = Span(
            "s1",
            "r",
            "SELECT Secret FROM Orders",
            new Dictionary<string, string>
            {
                ["db.system.name"] = "mssql",
                ["db.query.text"] = "SELECT Secret FROM Orders",
            }) with
        {
            Kind = SpanKind.Client,
            Status = SpanStatus.Error,
            StatusMessage = "Timed out for anna@example.com",
            Events =
            [
                new SpanEvent(
                    _at,
                    "exception",
                    new Dictionary<string, string>
                    {
                        ["exception.type"] = "TimeoutException",
                        ["exception.stacktrace"] = "at Read()",
                    }),
            ],
        };
        var lines = new Dictionary<string, string>
        {
            ["db.system.name"] = "mssql",
            ["db.query.text"] = "SELECT Secret FROM Lines",
        };

        if (summary is not null)
        {
            lines["db.query.summary"] = summary;
        }

        var repeated = Enumerable.Range(0, 10)
            .Select(index => Span($"l{index}", "r", "SELECT Secret FROM Lines", lines) with
            {
                Kind = SpanKind.Client,
                Start = _at.AddMilliseconds(index),
            });

        return [request, failed, .. repeated];
    }

    private static Span Span(string id, string? parent, string name, Dictionary<string, string> attributes) => new(
        "t1",
        id,
        parent,
        name,
        SpanKind.Server,
        _at,
        TimeSpan.FromMilliseconds(10),
        SpanStatus.Ok,
        null,
        "shop",
        "production",
        "web-01",
        attributes,
        new Dictionary<string, string> { ["service.name"] = "shop" },
        [],
        [],
        SpanDropped.None);
}
