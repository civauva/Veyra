using OpenTelemetry.Proto.Collector.Metrics.V1;
using OpenTelemetry.Proto.Collector.Trace.V1;
using OpenTelemetry.Proto.Common.V1;
using OpenTelemetry.Proto.Metrics.V1;
using OpenTelemetry.Proto.Resource.V1;
using OpenTelemetry.Proto.Trace.V1;
using Veyra.Core.Security;
using Veyra.Ingestion.Browser;
using Veyra.Ingestion.Tests.Otlp;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>
/// The filter every browser request passes before it is queued (ADR 0038): the app's own service and environment,
/// and no personal data.
/// </summary>
public class BrowserScrubberTests
{
    private static readonly BrowserAppCheck _app = new(
        Guid.CreateVersion7(),
        "vpower-web",
        "production",
        ["https://app.example.com"],
        600,
        20_000);

    [Fact]
    public void Scrub_Logs_SetTheAppsServiceAndEnvironmentWhateverTheBrowserSent()
    {
        var request = OtlpRequests.Single("payments-api", "staging", OtlpRequests.Record("failed"));

        BrowserScrubber.Scrub(request, _app);

        var resource = request.ResourceLogs[0].Resource;
        Assert.Equal("vpower-web", Value(resource.Attributes, "service.name"));
        Assert.Equal("production", Value(resource.Attributes, "deployment.environment.name"));
    }

    [Fact]
    public void Scrub_Logs_WithoutAResource_GetTheAppsServiceAndEnvironment()
    {
        var request = OtlpRequests.Single("x", null, OtlpRequests.Record("failed"));
        request.ResourceLogs[0].Resource = null;

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal("vpower-web", Value(request.ResourceLogs[0].Resource.Attributes, "service.name"));
    }

    [Fact]
    public void Scrub_Resource_KeepsOnlyWhatDescribesTheApp()
    {
        var request = OtlpRequests.Single("x", null, OtlpRequests.Record("failed"));
        var attributes = request.ResourceLogs[0].Resource.Attributes;
        attributes.Add(OtlpRequests.Attribute("service.version", "2.4.1"));
        attributes.Add(OtlpRequests.Attribute("telemetry.sdk.language", "webjs"));
        attributes.Add(OtlpRequests.Attribute("browser.mobile", "false"));
        attributes.Add(OtlpRequests.Attribute("host.name", "db-01"));
        attributes.Add(OtlpRequests.Attribute("deployment.environment", "staging"));
        attributes.Add(OtlpRequests.Attribute("veyra.agent", "built-in"));

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal(
            ["browser.mobile", "deployment.environment.name", "service.name", "service.version", "telemetry.sdk.language"],
            attributes.Select(attribute => attribute.Key).Order(StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("url.full", "https://app.example.com/vehicles/42?driver=7&token=abc#top", "https://app.example.com/vehicles/42")]
    [InlineData("http.url", "https://api.example.com/orders?id=5", "https://api.example.com/orders")]
    [InlineData("http.target", "/orders?id=5", "/orders")]
    [InlineData("url.original", "/page#section", "/page")]
    [InlineData("url.template", "/vehicles/{id}", "/vehicles/{id}")]
    public void Scrub_UrlAttributes_LoseTheirQueryAndFragment(string key, string value, string kept)
    {
        var record = OtlpRequests.Record("failed");
        record.Attributes.Add(OtlpRequests.Attribute(key, value));
        var request = OtlpRequests.Single("x", null, record);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal(kept, Value(record.Attributes, key));
    }

    [Theory]
    [InlineData("url.query")]
    [InlineData("url.fragment")]
    [InlineData("enduser.id")]
    [InlineData("enduser.role")]
    [InlineData("user.email")]
    [InlineData("client.address")]
    [InlineData("http.client_ip")]
    [InlineData("network.peer.address")]
    [InlineData("veyra_record")]
    [InlineData("veyra.probe")]
    [InlineData("veyra.actions")]
    [InlineData("veyra.sample.rates")]
    public void Scrub_PersonalOrInternalAttributes_AreDropped(string key)
    {
        var record = OtlpRequests.Record("failed");
        record.Attributes.Add(OtlpRequests.Attribute(key, "value"));
        record.Attributes.Add(OtlpRequests.Attribute("session.id", "a1b2"));
        var request = OtlpRequests.Single("x", null, record);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal(["session.id"], record.Attributes.Select(attribute => attribute.Key));
    }

    [Theory]
    [InlineData("veyra.action")]
    [InlineData("veyra.sample.reason")]
    [InlineData("veyra.sample.rate")]
    [InlineData("veyra.catch")]
    public void Scrub_ClickAttributesOfADR0086_AreKept(string key)
    {
        var record = OtlpRequests.Record("click");
        record.Attributes.Add(OtlpRequests.Attribute(key, "value"));
        var request = OtlpRequests.Single("x", null, record);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal([key], record.Attributes.Select(attribute => attribute.Key));
    }

    [Theory]
    [InlineData("Login failed for jane.doe@example.com", "Login failed for [email]")]
    [InlineData(
        "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.abcDEF123_-x rejected",
        "token [token] rejected")]
    [InlineData("Authorization: Bearer abc.def-123", "Authorization: Bearer [token]")]
    [InlineData("GET /api/x?access_token=s3cr3t&page=2", "GET /api/x?access_token=[masked]&page=2")]
    [InlineData("password=hunter2; next", "password=[masked]; next")]
    [InlineData("{\"secret\": \"abc\", \"name\": \"x\"}", "{\"secret\":\"[masked]\", \"name\": \"x\"}")]
    [InlineData("monkey=banana", "monkey=banana")]
    public void Scrub_LogBody_HasSecretsAndEmailAddressesMasked(string body, string masked)
    {
        var record = OtlpRequests.Record(body);
        var request = OtlpRequests.Single("x", null, record);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal(masked, record.Body.StringValue);
    }

    [Fact]
    public void Scrub_ExceptionAttributes_HaveSecretsMasked()
    {
        var record = OtlpRequests.Record("Unhandled exception");
        record.Attributes.Add(OtlpRequests.Attribute("exception.message", "No user jane@example.com"));
        record.Attributes.Add(OtlpRequests.Attribute(
            "exception.stacktrace",
            "at Login(password=abc)\n   at Main()"));
        var request = OtlpRequests.Single("x", null, record);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal("No user [email]", Value(record.Attributes, "exception.message"));
        Assert.Equal("at Login(password=[masked])\n   at Main()", Value(record.Attributes, "exception.stacktrace"));
    }

    [Fact]
    public void Scrub_NestedValues_AreMaskedToo()
    {
        var record = OtlpRequests.Record("x");
        var list = new ArrayValue();
        list.Values.Add(new AnyValue { StringValue = "mail me at a@b.example" });
        record.Attributes.Add(new KeyValue { Key = "notes", Value = new AnyValue { ArrayValue = list } });
        var request = OtlpRequests.Single("x", null, record);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal("mail me at [email]", record.Attributes[0].Value.ArrayValue.Values[0].StringValue);
    }

    [Fact]
    public void Scrub_UserAgent_IsShortenedToTheBrowserAndItsMajorVersion()
    {
        var request = OtlpRequests.Single("x", null, OtlpRequests.Record("x"));
        request.ResourceLogs[0].Resource.Attributes.Add(OtlpRequests.Attribute(
            "user_agent.original",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"));

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal("Chrome 131", Value(request.ResourceLogs[0].Resource.Attributes, "user_agent.original"));
    }

    [Fact]
    public void Scrub_Spans_HaveTheirAttributesEventsAndStatusCleaned()
    {
        var span = new Span
        {
            Name = "GET /api/orders",
            Status = new Status { Message = "failed for jane@example.com" },
        };
        span.Attributes.Add(OtlpRequests.Attribute("http.url", "https://api.example.com/orders?id=5"));
        span.Attributes.Add(OtlpRequests.Attribute("http.user_agent", "Mozilla/5.0 Firefox/133.0"));
        span.Attributes.Add(OtlpRequests.Attribute("enduser.id", "42"));
        var spanEvent = new Span.Types.Event { Name = "exception" };
        spanEvent.Attributes.Add(OtlpRequests.Attribute("exception.message", "token=abc"));
        span.Events.Add(spanEvent);
        var request = Traces(span);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal("vpower-web", Value(request.ResourceSpans[0].Resource.Attributes, "service.name"));
        Assert.Equal("https://api.example.com/orders", Value(span.Attributes, "http.url"));
        Assert.Equal("Firefox 133", Value(span.Attributes, "http.user_agent"));
        Assert.DoesNotContain(span.Attributes, attribute => attribute.Key == "enduser.id");
        Assert.Equal("token=[masked]", Value(span.Events[0].Attributes, "exception.message"));
        Assert.Equal("failed for [email]", span.Status.Message);
    }

    [Fact]
    public void Scrub_Metrics_HaveTheAppsResourceAndCleanPointAttributes()
    {
        var point = new HistogramDataPoint { Count = 1, Sum = 1900 };
        point.Attributes.Add(OtlpRequests.Attribute("url.template", "/vehicles/{id}"));
        point.Attributes.Add(OtlpRequests.Attribute("url.full", "https://app.example.com/vehicles/42?x=1"));
        var histogram = new Histogram();
        histogram.DataPoints.Add(point);
        var scope = new ScopeMetrics();
        scope.Metrics.Add(new Metric { Name = "web_vitals.lcp", Histogram = histogram });
        var resourceMetrics = new ResourceMetrics { Resource = new Resource() };
        resourceMetrics.ScopeMetrics.Add(scope);
        var request = new ExportMetricsServiceRequest();
        request.ResourceMetrics.Add(resourceMetrics);

        BrowserScrubber.Scrub(request, _app);

        Assert.Equal("production", Value(resourceMetrics.Resource.Attributes, "deployment.environment.name"));
        Assert.Equal("/vehicles/{id}", Value(point.Attributes, "url.template"));
        Assert.Equal("https://app.example.com/vehicles/42", Value(point.Attributes, "url.full"));
    }

    [Fact]
    public void Count_Requests_CountTheirRecordsSpansAndPoints()
    {
        var logs = OtlpRequests.Single("x", null, OtlpRequests.Record("a"), OtlpRequests.Record("b"));
        var traces = Traces(new Span(), new Span(), new Span());

        Assert.Equal(2, BrowserScrubber.Count(logs));
        Assert.Equal(3, BrowserScrubber.Count(traces));
    }

    private static ExportTraceServiceRequest Traces(params Span[] spans)
    {
        var scope = new ScopeSpans();
        scope.Spans.AddRange(spans);
        var resourceSpans = new ResourceSpans { Resource = new Resource() };
        resourceSpans.ScopeSpans.Add(scope);
        var request = new ExportTraceServiceRequest();
        request.ResourceSpans.Add(resourceSpans);

        return request;
    }

    private static string? Value(IEnumerable<KeyValue> attributes, string key) =>
        attributes.FirstOrDefault(attribute => attribute.Key == key)?.Value.StringValue;
}
