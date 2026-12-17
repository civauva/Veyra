using System.Text.RegularExpressions;
using Google.Protobuf.Collections;
using OpenTelemetry.Proto.Collector.Logs.V1;
using OpenTelemetry.Proto.Collector.Metrics.V1;
using OpenTelemetry.Proto.Collector.Trace.V1;
using OpenTelemetry.Proto.Common.V1;
using OpenTelemetry.Proto.Metrics.V1;
using OpenTelemetry.Proto.Resource.V1;
using Veyra.Core.Security;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// The filter every browser request passes before it is queued (ADR 0038). It writes the request as the app's own
/// service and environment, and removes personal data, whatever the app already masked.
/// </summary>
/// <remarks>
/// <list type="bullet">
/// <item>Resources keep only what describes the app; <c>host.name</c> and the like are dropped, so a browser cannot
/// write into a host's, a container's, or a database's block.</item>
/// <item>URLs lose their query and fragment; <c>url.template</c>, the page's route, stays.</item>
/// <item>E-mail addresses, JSON Web Tokens, <c>Bearer</c> tokens, and secret values are masked in every string.</item>
/// <item>User agents are shortened to the browser and its major version.</item>
/// <item>Every resource is marked <c>telemetry.sdk.language = webjs</c>, because the key says a browser sent it.</item>
/// <item>End users, client addresses, and Veyra's own internal attributes are dropped, but for what a click says about
/// itself (ADR 0086).</item>
/// </list>
/// The request is changed in place.
/// </remarks>
internal static partial class BrowserScrubber
{
    private const string _serviceName = "service.name";

    private const string _environmentName = "deployment.environment.name";

    private const string _sdkLanguage = "telemetry.sdk.language";

    /// <summary>What Veyra writes as the SDK language of everything a browser key sends (ADR 0087).</summary>
    public const string BrowserLanguage = "webjs";

    private static readonly HashSet<string> _resourceKeys =
        new(["service.version", "service.namespace", "user_agent.original"], StringComparer.Ordinal);

    private static readonly string[] _resourcePrefixes = ["telemetry.sdk.", "telemetry.distro.", "browser."];

    private static readonly HashSet<string> _urlKeys =
        new(["url.full", "url.original", "http.url", "http.target"], StringComparer.Ordinal);

    private static readonly HashSet<string> _userAgentKeys =
        new(["user_agent.original", "http.user_agent"], StringComparer.Ordinal);

    private static readonly HashSet<string> _droppedKeys = new(
        [
            "url.query",
            "url.fragment",
            "client.address",
            "http.client_ip",
            "network.peer.address",
            "net.peer.ip",
            "net.sock.peer.addr",
        ],
        StringComparer.Ordinal);

    private static readonly string[] _droppedPrefixes = ["enduser.", "user."];

    // What a click says about itself (ADR 0086), the only attributes of Veyra's own a browser may send: forging them
    // can only make a rule end sooner or an estimate wrong, within the app's limits.
    private static readonly HashSet<string> _clickKeys = new(
        ["veyra.action", "veyra.sample.reason", "veyra.sample.rate", "veyra.catch"],
        StringComparer.Ordinal);

    /// <summary>Cleans a logs request.</summary>
    /// <param name="request">The decoded request; changed in place.</param>
    /// <param name="app">The app its key belongs to.</param>
    public static void Scrub(ExportLogsServiceRequest request, BrowserAppCheck app)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(app);

        foreach (var resourceLogs in request.ResourceLogs)
        {
            resourceLogs.Resource = Resource(resourceLogs.Resource, app);

            foreach (var scope in resourceLogs.ScopeLogs)
            {
                Scope(scope.Scope);

                foreach (var record in scope.LogRecords)
                {
                    Attributes(record.Attributes);
                    record.Body = Value(record.Body);
                    record.EventName = Mask(record.EventName);
                }
            }
        }
    }

    /// <summary>Cleans a traces request.</summary>
    /// <param name="request">The decoded request; changed in place.</param>
    /// <param name="app">The app its key belongs to.</param>
    public static void Scrub(ExportTraceServiceRequest request, BrowserAppCheck app)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(app);

        foreach (var resourceSpans in request.ResourceSpans)
        {
            resourceSpans.Resource = Resource(resourceSpans.Resource, app);

            foreach (var scope in resourceSpans.ScopeSpans)
            {
                Scope(scope.Scope);

                foreach (var span in scope.Spans)
                {
                    span.Name = Mask(span.Name);
                    Attributes(span.Attributes);

                    foreach (var spanEvent in span.Events)
                    {
                        spanEvent.Name = Mask(spanEvent.Name);
                        Attributes(spanEvent.Attributes);
                    }

                    foreach (var link in span.Links)
                    {
                        Attributes(link.Attributes);
                    }

                    if (span.Status is { } status)
                    {
                        status.Message = Mask(status.Message);
                    }
                }
            }
        }
    }

    /// <summary>Cleans a metrics request.</summary>
    /// <param name="request">The decoded request; changed in place.</param>
    /// <param name="app">The app its key belongs to.</param>
    public static void Scrub(ExportMetricsServiceRequest request, BrowserAppCheck app)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(app);

        foreach (var resourceMetrics in request.ResourceMetrics)
        {
            resourceMetrics.Resource = Resource(resourceMetrics.Resource, app);

            foreach (var scope in resourceMetrics.ScopeMetrics)
            {
                Scope(scope.Scope);

                foreach (var metric in scope.Metrics)
                {
                    Points(metric);
                }
            }
        }
    }

    /// <summary>The log records in a request, which is what the limits count.</summary>
    /// <param name="request">The decoded request.</param>
    /// <returns>How many records it holds.</returns>
    public static int Count(ExportLogsServiceRequest request) =>
        request.ResourceLogs.SelectMany(resource => resource.ScopeLogs).Sum(scope => scope.LogRecords.Count);

    /// <summary>The spans in a request, which is what the limits count.</summary>
    /// <param name="request">The decoded request.</param>
    /// <returns>How many spans it holds.</returns>
    public static int Count(ExportTraceServiceRequest request) =>
        request.ResourceSpans.SelectMany(resource => resource.ScopeSpans).Sum(scope => scope.Spans.Count);

    /// <summary>The data points in a request, which is what the limits count.</summary>
    /// <param name="request">The decoded request.</param>
    /// <returns>How many points it holds.</returns>
    public static int Count(ExportMetricsServiceRequest request) =>
        request.ResourceMetrics
            .SelectMany(resource => resource.ScopeMetrics)
            .SelectMany(scope => scope.Metrics)
            .Sum(metric => metric.DataCase switch
            {
                Metric.DataOneofCase.Gauge => metric.Gauge.DataPoints.Count,
                Metric.DataOneofCase.Sum => metric.Sum.DataPoints.Count,
                Metric.DataOneofCase.Histogram => metric.Histogram.DataPoints.Count,
                Metric.DataOneofCase.ExponentialHistogram => metric.ExponentialHistogram.DataPoints.Count,
                Metric.DataOneofCase.Summary => metric.Summary.DataPoints.Count,
                _ => 0,
            });

    /// <summary>Masks e-mail addresses, tokens, and secret values in a string.</summary>
    /// <param name="text">The text, or <see langword="null"/>.</param>
    /// <returns>The text with each of them replaced by a marker such as <c>[email]</c>.</returns>
    public static string Mask(string? text)
    {
        if (string.IsNullOrEmpty(text))
        {
            return text ?? string.Empty;
        }

        var masked = JsonWebToken().Replace(text, "[token]");
        masked = BearerToken().Replace(masked, "Bearer [token]");
        masked = SecretPair().Replace(masked, "$1=[masked]");
        masked = SecretJsonPair().Replace(masked, "\"$1\":\"[masked]\"");

        return EmailAddress().Replace(masked, "[email]");
    }

    private static Resource Resource(Resource? resource, BrowserAppCheck app)
    {
        resource ??= new Resource();
        var attributes = resource.Attributes;

        for (var index = attributes.Count - 1; index >= 0; index--)
        {
            var key = attributes[index].Key;
            var describesTheApp = key != _sdkLanguage
                && (_resourceKeys.Contains(key)
                    || _resourcePrefixes.Any(prefix => key.StartsWith(prefix, StringComparison.Ordinal)));

            if (describesTheApp)
            {
                attributes[index].Value = Value(key, attributes[index].Value);
            }
            else
            {
                attributes.RemoveAt(index);
            }
        }

        attributes.Add(new KeyValue { Key = _serviceName, Value = new AnyValue { StringValue = app.Service } });
        attributes.Add(new KeyValue { Key = _environmentName, Value = new AnyValue { StringValue = app.Environment } });

        // The key says a browser sent it, whatever the page built: clicks and the split by layer read this (ADR 0087).
        attributes.Add(new KeyValue { Key = _sdkLanguage, Value = new AnyValue { StringValue = BrowserLanguage } });

        return resource;
    }

    private static void Scope(InstrumentationScope? scope)
    {
        if (scope is not null)
        {
            Attributes(scope.Attributes);
        }
    }

    private static void Attributes(RepeatedField<KeyValue> attributes)
    {
        for (var index = attributes.Count - 1; index >= 0; index--)
        {
            var key = attributes[index].Key;

            if (IsDropped(key))
            {
                attributes.RemoveAt(index);
            }
            else
            {
                attributes[index].Value = Value(key, attributes[index].Value);
            }
        }
    }

    private static bool IsDropped(string key) =>
        _droppedKeys.Contains(key)
        || _droppedPrefixes.Any(prefix => key.StartsWith(prefix, StringComparison.Ordinal))
        || (key.StartsWith("veyra", StringComparison.OrdinalIgnoreCase) && !_clickKeys.Contains(key));

    private static AnyValue? Value(string key, AnyValue? value)
    {
        if (value?.ValueCase == AnyValue.ValueOneofCase.StringValue)
        {
            if (_userAgentKeys.Contains(key))
            {
                return new AnyValue { StringValue = UserAgents.Shorten(value.StringValue) };
            }

            if (_urlKeys.Contains(key))
            {
                return new AnyValue { StringValue = Mask(WithoutQuery(value.StringValue)) };
            }
        }

        return Value(value);
    }

    private static AnyValue? Value(AnyValue? value)
    {
        switch (value?.ValueCase)
        {
            case AnyValue.ValueOneofCase.StringValue:
                value.StringValue = Mask(value.StringValue);
                break;
            case AnyValue.ValueOneofCase.ArrayValue:
                foreach (var item in value.ArrayValue.Values)
                {
                    Value(item);
                }

                break;
            case AnyValue.ValueOneofCase.KvlistValue:
                Attributes(value.KvlistValue.Values);
                break;
        }

        return value;
    }

    private static void Points(Metric metric)
    {
        switch (metric.DataCase)
        {
            case Metric.DataOneofCase.Gauge:
                Numbers(metric.Gauge.DataPoints);
                break;
            case Metric.DataOneofCase.Sum:
                Numbers(metric.Sum.DataPoints);
                break;
            case Metric.DataOneofCase.Histogram:
                foreach (var point in metric.Histogram.DataPoints)
                {
                    Attributes(point.Attributes);
                    Exemplars(point.Exemplars);
                }

                break;
            case Metric.DataOneofCase.ExponentialHistogram:
                foreach (var point in metric.ExponentialHistogram.DataPoints)
                {
                    Attributes(point.Attributes);
                    Exemplars(point.Exemplars);
                }

                break;
            case Metric.DataOneofCase.Summary:
                foreach (var point in metric.Summary.DataPoints)
                {
                    Attributes(point.Attributes);
                }

                break;
        }
    }

    private static void Numbers(RepeatedField<NumberDataPoint> points)
    {
        foreach (var point in points)
        {
            Attributes(point.Attributes);
            Exemplars(point.Exemplars);
        }
    }

    private static void Exemplars(RepeatedField<Exemplar> exemplars)
    {
        foreach (var exemplar in exemplars)
        {
            Attributes(exemplar.FilteredAttributes);
        }
    }

    private static string WithoutQuery(string url)
    {
        var end = url.IndexOfAny(['?', '#']);

        return end < 0 ? url : url[..end];
    }

    [GeneratedRegex(@"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}", RegexOptions.CultureInvariant)]
    private static partial Regex EmailAddress();

    [GeneratedRegex(@"\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*", RegexOptions.CultureInvariant)]
    private static partial Regex JsonWebToken();

    [GeneratedRegex(@"\bbearer\s+[A-Za-z0-9._~+/=-]+", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex BearerToken();

    [GeneratedRegex(
        @"\b(access_token|id_token|refresh_token|api_key|apikey|password|passwd|secret|token|key)=[^&\s""';,)]+",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex SecretPair();

    [GeneratedRegex(
        @"""(access_token|id_token|refresh_token|api_key|apikey|password|passwd|secret|token|key)""\s*:\s*""[^""]*""",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex SecretJsonPair();
}
