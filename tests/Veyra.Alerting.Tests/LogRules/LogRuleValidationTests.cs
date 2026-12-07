using System.Globalization;
using Veyra.Alerting.Api;
using Veyra.Alerting.LogRules;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.LogRules;

/// <summary>
/// An alert rule on a log query as an Editor saves it (ADR 0060 section 5): every field is checked, and each problem is
/// named by its field so the editor can show it there.
/// </summary>
public class LogRuleValidationTests
{
    [Fact]
    public void Validate_CompleteRule_GivesItsDraft()
    {
        var errors = LogRuleValidation.Validate(Input(), out var draft);

        Assert.Empty(errors);
        Assert.NotNull(draft);
        Assert.Equal("Billing charges failing", draft.Name);
        Assert.Equal(AlertSubject.Service("billing"), draft.Subject);
        Assert.Equal(TimeSpan.FromMinutes(5), draft.Window);
        Assert.Equal(LogRuleComparison.Above, draft.Comparison);
        Assert.Equal(5, draft.Threshold);
        Assert.Equal(AlertSeverity.Critical, draft.Severity);
        Assert.Null(draft.Environment);
        Assert.True(draft.Enabled);
        Assert.Empty(draft.Channels);
    }

    [Fact]
    public void Validate_HostAndEnvironment_KeepsThem()
    {
        var errors = LogRuleValidation.Validate(
            Input() with { SubjectKind = "host", SubjectName = "web-1", Environment = " production " },
            out var draft);

        Assert.Empty(errors);
        Assert.Equal(AlertSubject.Host("web-1"), draft!.Subject);
        Assert.Equal("production", draft.Environment);
    }

    [Theory]
    [InlineData("name", "")]
    [InlineData("query", "")]
    [InlineData("query", "service:billing AND (")]
    [InlineData("subjectKind", "database")]
    [InlineData("subjectName", " ")]
    [InlineData("windowMinutes", "0")]
    [InlineData("windowMinutes", "61")]
    [InlineData("comparison", "equal")]
    [InlineData("threshold", "-1")]
    [InlineData("severity", "error")]
    [InlineData("meaning", "")]
    [InlineData("fix", " ")]
    public void Validate_WrongField_NamesThatField(string field, string value)
    {
        var input = field switch
        {
            "name" => Input() with { Name = value },
            "query" => Input() with { Query = value },
            "subjectKind" => Input() with { SubjectKind = value },
            "subjectName" => Input() with { SubjectName = value },
            "windowMinutes" => Input() with { WindowMinutes = int.Parse(value, CultureInfo.InvariantCulture) },
            "comparison" => Input() with { Comparison = value },
            "threshold" => Input() with { Threshold = long.Parse(value, CultureInfo.InvariantCulture) },
            "severity" => Input() with { Severity = value },
            "meaning" => Input() with { Meaning = value },
            _ => Input() with { Fix = value },
        };

        var errors = LogRuleValidation.Validate(input, out var draft);

        Assert.Null(draft);
        Assert.Equal([field], errors.Keys);
    }

    [Fact]
    public void Validate_QueryThatStopsParsing_SaysWhereAndWhat()
    {
        var errors = LogRuleValidation.Validate(Input() with { Query = "service:billing AND (" }, out _);

        Assert.Matches("^At character \\d+: ", Assert.Single(errors["query"]));
    }

    [Fact]
    public void Validate_FewerThanNone_IsRefused()
    {
        var errors = LogRuleValidation.Validate(Input() with { Comparison = "below", Threshold = 0 }, out _);

        Assert.Equal(["threshold"], errors.Keys);
    }

    [Fact]
    public void Validate_TooManyChannels_IsRefused()
    {
        var channels = Enumerable.Range(0, 21).Select(_ => Guid.NewGuid()).ToList();

        var errors = LogRuleValidation.Validate(Input() with { Channels = channels }, out _);

        Assert.Equal(["channels"], errors.Keys);
    }

    private static LogRuleInput Input() =>
        new(
            Name: " Billing charges failing ",
            Query: "service:billing AND level>=error AND \"Charge for\"",
            Environment: null,
            SubjectKind: "service",
            SubjectName: "billing",
            WindowMinutes: 5,
            Comparison: "above",
            Threshold: 5,
            Severity: "critical",
            Meaning: "Customers cannot pay.",
            Fix: "Check the card provider's status page.",
            Enabled: null,
            Channels: null);
}
