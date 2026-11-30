using Veyra.Core.Security;

namespace Veyra.Core.Tests.Security;

/// <summary>What a person whose teams hide a kind of sensitive data gets instead of it (ADR 0047).</summary>
public sealed class SensitiveDataTests
{
    [Fact]
    public void Text_Shown_KeepsTheValue()
    {
        Assert.Equal("SELECT 1", SensitiveData.Text("SELECT 1", shown: true));
    }

    [Fact]
    public void Text_Hidden_AnswersTheMarker()
    {
        Assert.Equal("hidden for your teams", SensitiveData.Text("SELECT * FROM Orders", shown: false));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public void Text_HiddenButNothingThere_StaysNothing(string? value)
    {
        Assert.Equal(value, SensitiveData.Text(value, shown: false));
    }

    [Theory]
    [InlineData("service.name")]
    [InlineData("service.version")]
    [InlineData("deployment.environment")]
    [InlineData("deployment.environment.name")]
    [InlineData("host.name")]
    [InlineData("host.id")]
    [InlineData("container.id")]
    [InlineData("k8s.pod.name")]
    [InlineData("k8s.namespace.name")]
    [InlineData("telemetry.sdk.language")]
    [InlineData("otel.scope.name")]
    [InlineData("http.request.method")]
    [InlineData("http.response.status_code")]
    [InlineData("http.route")]
    [InlineData("url.scheme")]
    [InlineData("server.address")]
    [InlineData("server.port")]
    [InlineData("db.system")]
    [InlineData("db.system.name")]
    [InlineData("db.operation.name")]
    [InlineData("db.query.summary")]
    [InlineData("error.type")]
    [InlineData("exception.type")]
    [InlineData("code.function.name")]
    [InlineData("code.namespace")]
    public void IsIdentity_IdentityOrStructureKey_True(string key)
    {
        Assert.True(SensitiveData.IsIdentity(key));
    }

    [Theory]
    [InlineData("exception.stacktrace")]
    [InlineData("exception.message")]
    [InlineData("db.query.text")]
    [InlineData("db.statement")]
    [InlineData("url.full")]
    [InlineData("url.query")]
    [InlineData("user.id")]
    [InlineData("enduser.id")]
    [InlineData("http.request.header.authorization")]
    [InlineData("k8s.pod.uid")]
    [InlineData("servicename")]
    [InlineData("hostname")]
    [InlineData("customer.email")]
    public void IsIdentity_AnythingElse_False(string key)
    {
        Assert.False(SensitiveData.IsIdentity(key));
    }

    [Fact]
    public void Details_Hidden_KeepsOnlyIdentityKeys()
    {
        var attributes = new Dictionary<string, string>
        {
            ["service.name"] = "checkout",
            ["http.route"] = "/pay",
            ["exception.stacktrace"] = "at Pay()",
            ["user.id"] = "42",
        };

        var kept = SensitiveData.Details(attributes, shown: false);

        Assert.Equal(["http.route", "service.name"], kept.Keys.Order(StringComparer.Ordinal));
    }

    [Fact]
    public void Details_Shown_KeepsTheSameDictionary()
    {
        var attributes = new Dictionary<string, string> { ["user.id"] = "42" };

        Assert.Same(attributes, SensitiveData.Details(attributes, shown: true));
    }

    [Fact]
    public void SpanName_StatementAsNameWithSummary_AnswersTheSummary()
    {
        var attributes = new Dictionary<string, string>
        {
            ["db.query.text"] = "SELECT * FROM Orders WHERE Id = 7",
            ["db.query.summary"] = "SELECT Orders",
        };

        Assert.Equal(
            "SELECT Orders",
            SensitiveData.SpanName("SELECT * FROM Orders WHERE Id = 7", attributes, showSqlText: false));
    }

    [Fact]
    public void SpanName_StatementAsNameWithoutSummary_AnswersTheSystemsQuery()
    {
        var attributes = new Dictionary<string, string>
        {
            ["db.statement"] = "UPDATE Orders SET Paid = 1",
            ["db.system"] = "mssql",
        };

        Assert.Equal("mssql query", SensitiveData.SpanName("UPDATE Orders SET Paid = 1", attributes, false));
    }

    [Fact]
    public void SpanName_NameStartsWithTheStatement_IsReplaced()
    {
        var attributes = new Dictionary<string, string> { ["db.query.text"] = "SELECT 1" };

        Assert.Equal("database query", SensitiveData.SpanName("SELECT 1 /* app */", attributes, false));
    }

    [Fact]
    public void SpanName_ShortNameNotTheStatement_Stays()
    {
        var attributes = new Dictionary<string, string> { ["db.query.text"] = "SELECT * FROM Orders" };

        Assert.Equal("orders.read", SensitiveData.SpanName("orders.read", attributes, false));
    }

    [Fact]
    public void SpanName_SqlTextShown_Stays()
    {
        var attributes = new Dictionary<string, string> { ["db.query.text"] = "SELECT 1" };

        Assert.Equal("SELECT 1", SensitiveData.SpanName("SELECT 1", attributes, true));
    }

    [Fact]
    public void SpanName_NameIsTheStatementCutShort_IsReplaced()
    {
        var attributes = new Dictionary<string, string>
        {
            ["db.statement"] = "SELECT * FROM Orders WHERE CustomerId = @id",
        };

        Assert.Equal("database query", SensitiveData.SpanName("SELECT * FROM Orders WHERE", attributes, false));
    }

    [Theory]
    [InlineData("db.query.text", false, true, SensitiveData.SqlProblem)]
    [InlineData("db.statement", false, true, SensitiveData.SqlProblem)]
    [InlineData("query_text", false, false, SensitiveData.SqlProblem)]
    [InlineData("db.query.text", true, false, SensitiveData.DetailsProblem)]
    [InlineData("user.id", true, false, SensitiveData.DetailsProblem)]
    [InlineData("http.route", false, false, null)]
    [InlineData("user.id", false, true, null)]
    public void FilterProblem_KeyOfAHiddenKind_IsRefused(string key, bool sql, bool details, string? expected)
    {
        Assert.Equal(expected, SensitiveData.FilterProblem([key], sql, details));
    }
}
