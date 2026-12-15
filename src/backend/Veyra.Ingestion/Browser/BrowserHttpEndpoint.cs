using Google.Protobuf;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using OpenTelemetry.Proto.Collector.Logs.V1;
using OpenTelemetry.Proto.Collector.Metrics.V1;
using OpenTelemetry.Proto.Collector.Trace.V1;
using Veyra.Core.Security;
using Veyra.Ingestion.Otlp;
using Veyra.Ingestion.Pipeline;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// The OTLP/HTTP endpoints for web apps in the browser, <c>POST /browser/v1/logs</c>, <c>/browser/v1/traces</c>, and
/// <c>/browser/v1/metrics</c> (ADR 0038), and their CORS preflights.
/// </summary>
/// <remarks>
/// <list type="bullet">
/// <item>The key is a browser app's send key (<c>vbk_</c>) in <c>Authorization: Bearer</c>; a server's key is refused.
/// Without a valid key: 401, and after twenty wrong keys a minute from one address, 429.</item>
/// <item>The request's <c>Origin</c> must be one of its app's sites: 403 otherwise.</item>
/// <item>Over the app's limit per visitor or per app: 429 with <c>Retry-After</c>, and nothing is queued.</item>
/// <item>Bodies are at most 256 KB after decompression: 413 otherwise.</item>
/// <item>The filter sets the app's service and environment and removes personal data before the pipeline.</item>
/// </list>
/// </remarks>
internal static class BrowserHttpEndpoint
{
    /// <summary>The largest body accepted, after decompression. A browser's batches are small.</summary>
    public const int MaxBodyBytes = 256 * 1024;

    /// <summary>How long a browser keeps its app's configuration before it reads it again (ADR 0086).</summary>
    public const int ConfigRefreshSeconds = 60;

    // A day: browsers keep the preflight's answer this long, so they rarely ask before an export.
    private const string _preflightMaxAge = "86400";

    /// <summary>Maps the three endpoints and their preflights, open to anonymous callers: they check keys themselves.</summary>
    /// <param name="endpoints">The application's endpoint builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        foreach (var signal in new[] { "logs", "traces", "metrics" })
        {
            endpoints.MapMethods($"/browser/v1/{signal}", [HttpMethods.Options], PreflightPostAsync)
                .AllowAnonymous()
                .WithName($"BrowserPreflight-{signal}");
        }

        endpoints.MapPost("/browser/v1/logs", HandleLogsAsync)
            .AllowAnonymous()
            .WithMetadata(new RequestSizeLimitAttribute(MaxBodyBytes))
            .WithName("BrowserLogs");

        endpoints.MapPost("/browser/v1/traces", HandleTracesAsync)
            .AllowAnonymous()
            .WithMetadata(new RequestSizeLimitAttribute(MaxBodyBytes))
            .WithName("BrowserTraces");

        endpoints.MapPost("/browser/v1/metrics", HandleMetricsAsync)
            .AllowAnonymous()
            .WithMetadata(new RequestSizeLimitAttribute(MaxBodyBytes))
            .WithName("BrowserMetrics");

        // Which clicks to trace and the active catch rules (ADR 0086), read by the page about once a minute.
        endpoints.MapMethods("/browser/v1/config", [HttpMethods.Options], PreflightGetAsync)
            .AllowAnonymous()
            .WithName("BrowserPreflight-config");

        endpoints.MapGet("/browser/v1/config", HandleConfigAsync)
            .AllowAnonymous()
            .WithName("BrowserConfig");
    }

    /// <summary>
    /// Answers a CORS preflight. It carries no key, so it is allowed for an origin that any app lists; the request
    /// that follows is checked against its own app.
    /// </summary>
    private static Task<IResult> PreflightPostAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        CancellationToken cancellationToken) =>
        PreflightAsync(context, keys, HttpMethods.Post, cancellationToken);

    private static Task<IResult> PreflightGetAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        CancellationToken cancellationToken) =>
        PreflightAsync(context, keys, HttpMethods.Get, cancellationToken);

    private static async Task<IResult> PreflightAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        string method,
        CancellationToken cancellationToken)
    {
        if (!await AllowCorsAsync(context, keys, cancellationToken))
        {
            return Results.StatusCode(StatusCodes.Status403Forbidden);
        }

        var headers = context.Response.Headers;
        headers.AccessControlAllowMethods = method;
        headers.AccessControlAllowHeaders = "authorization, content-type";
        headers.AccessControlMaxAge = _preflightMaxAge;

        return Results.NoContent();
    }

    private static Task<IResult> HandleLogsAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        BrowserGate gate,
        LogPipeline pipeline,
        CancellationToken cancellationToken) =>
        HandleAsync(
            context,
            keys,
            gate,
            new Signal<ExportLogsServiceRequest, ExportLogsServiceResponse>(
                json => OtlpJson.ParseLogsRequest(json),
                ExportLogsServiceRequest.Parser.ParseFrom,
                BrowserScrubber.Count,
                BrowserScrubber.Scrub,
                (request, key) => pipeline.Accept(request, key),
                OtlpResponses.Logs),
            cancellationToken);

    private static Task<IResult> HandleTracesAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        BrowserGate gate,
        SpanPipeline pipeline,
        ClickCounter clicks,
        CancellationToken cancellationToken) =>
        HandleAsync(
            context,
            keys,
            gate,
            new Signal<ExportTraceServiceRequest, ExportTraceServiceResponse>(
                json => OtlpJson.ParseTracesRequest(json),
                ExportTraceServiceRequest.Parser.ParseFrom,
                BrowserScrubber.Count,
                BrowserScrubber.Scrub,
                (request, key) => pipeline.Accept(request, key),
                OtlpResponses.Traces)
            {
                // What the clicks say: the traces rules caught, and how often each action is clicked (ADR 0086).
                Observe = (request, app) => clicks.Observe(app.AppId, request),
            },
            cancellationToken);

    private static Task<IResult> HandleMetricsAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        BrowserGate gate,
        MetricPipeline pipeline,
        CancellationToken cancellationToken) =>
        HandleAsync(
            context,
            keys,
            gate,
            new Signal<ExportMetricsServiceRequest, ExportMetricsServiceResponse>(
                json => OtlpJson.ParseMetricsRequest(json),
                ExportMetricsServiceRequest.Parser.ParseFrom,
                BrowserScrubber.Count,
                BrowserScrubber.Scrub,
                (request, key) => AcceptMetrics(gate.Metrics, pipeline, request, key),
                OtlpResponses.Metrics),
            cancellationToken);

    private static async Task<IResult> HandleAsync<TRequest, TResponse>(
        HttpContext context,
        IBrowserAppKeys keys,
        BrowserGate gate,
        Signal<TRequest, TResponse> signal,
        CancellationToken cancellationToken)
        where TResponse : IMessage
    {
        // The browser may read the answer, even an error, when the site is one Veyra knows; it helps the app's
        // developers see a 401 or 429 instead of a bare CORS failure.
        await AllowCorsAsync(context, keys, cancellationToken);

        var client = context.Connection.RemoteIpAddress?.ToString() ?? "unknown";

        if (gate.Throttle.IsBlocked(client))
        {
            context.Response.Headers.RetryAfter = "60";

            return Results.StatusCode(StatusCodes.Status429TooManyRequests);
        }

        var app = await keys.ValidateAsync(OtlpHttpBodies.BearerToken(context.Request), cancellationToken);

        if (app is null)
        {
            gate.Throttle.RecordFailure(client);
            context.Response.Headers.WWWAuthenticate = "Bearer";

            return Results.Unauthorized();
        }

        var mediaType = OtlpHttpBodies.MediaType(context.Request);

        if (mediaType is null)
        {
            return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);
        }

        var body = await OtlpHttpBodies.ReadAsync(context.Request, MaxBodyBytes, cancellationToken);

        if (body is null)
        {
            return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        TRequest request;

        try
        {
            request = mediaType == OtlpHttpBodies.Json
                ? signal.ParseJson(System.Text.Encoding.UTF8.GetString(body))
                : signal.ParseProtobuf(body);
        }
        catch (Exception exception) when (exception is InvalidProtocolBufferException or OtlpFormatException)
        {
            return Results.BadRequest();
        }

        var records = signal.Count(request);

        if (!app.Allows(context.Request.Headers.Origin.ToString()))
        {
            gate.Traffic.RefusedByOrigin(app.AppId, records);

            return Results.StatusCode(StatusCodes.Status403Forbidden);
        }

        if (!gate.Limiter.TryTake(app, client, records, out var retryAfter))
        {
            gate.Traffic.RefusedByLimit(app.AppId, records);
            context.Response.Headers.RetryAfter = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(
                System.Globalization.CultureInfo.InvariantCulture);

            return Results.StatusCode(StatusCodes.Status429TooManyRequests);
        }

        signal.Scrub(request, app);

        // The filter wrote every resource as the app's environment, which is the only one its key may send for.
        var result = signal.Accept(
            request,
            new IngestionKeyCheck(true, app.AppId, [app.Environment]) { FromBrowser = true });

        if (result.QueueFull)
        {
            context.Response.Headers.RetryAfter = "1";

            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }

        gate.Traffic.Taken(app.AppId, result.Accepted);
        signal.Observe?.Invoke(request, app);

        var response = signal.Respond(result);

        return mediaType == OtlpHttpBodies.Json
            ? Results.Text(OtlpJson.Format(response), OtlpHttpBodies.Json)
            : Results.Bytes(response.ToByteArray(), OtlpHttpBodies.Protobuf);
    }

    /// <summary>
    /// Answers which clicks the app's pages trace (ADR 0086): the share per action, which adjusts itself unless an Admin
    /// fixed it, and the active catch rules, a rule of one browser by the hash of its code only. Checked as the other
    /// endpoints are: the app's key, from one of its sites.
    /// </summary>
    private static async Task<IResult> HandleConfigAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        BrowserGate gate,
        ClickCounter clicks,
        CatchRuleStore rules,
        CancellationToken cancellationToken)
    {
        await AllowCorsAsync(context, keys, cancellationToken);

        var client = context.Connection.RemoteIpAddress?.ToString() ?? "unknown";

        if (gate.Throttle.IsBlocked(client))
        {
            context.Response.Headers.RetryAfter = "60";

            return Results.StatusCode(StatusCodes.Status429TooManyRequests);
        }

        var app = await keys.ValidateAsync(OtlpHttpBodies.BearerToken(context.Request), cancellationToken);

        if (app is null)
        {
            gate.Throttle.RecordFailure(client);
            context.Response.Headers.WWWAuthenticate = "Bearer";

            return Results.Unauthorized();
        }

        if (!app.Allows(context.Request.Headers.Origin.ToString()))
        {
            return Results.StatusCode(StatusCodes.Status403Forbidden);
        }

        var rates = TraceRates.For(clicks.ClicksPerHour(app.AppId), app.TraceRatePercent);
        var active = await rules.ActiveAsync(app.Service, app.Environment, cancellationToken);

        // Every page reads it about once a minute; a short cache spares Veyra the reads of a busy app's visitors.
        context.Response.Headers.CacheControl = "private, max-age=15";

        return Results.Ok(new BrowserConfigResponse(
            ConfigRefreshSeconds,
            Math.Round(rates.DefaultRate, 6),
            rates.Rates.ToDictionary(pair => pair.Key, pair => Math.Round(pair.Value, 6), StringComparer.Ordinal),
            [
                .. active.Select(rule => new BrowserCatchRuleResponse(
                    rule.Id,
                    rule.Action,
                    rule.Route,
                    rule.CodeHash,
                    rule.SlowerThanMs,
                    rule.FailedOnly)),
            ]));
    }

    /// <summary>
    /// Adds up the visitors' delta histograms into one series per page before the pipeline (ADR 0042), and reports
    /// what could not be kept together with what the pipeline refused.
    /// </summary>
    private static IngestResult AcceptMetrics(
        BrowserMetricAccumulator accumulator,
        MetricPipeline pipeline,
        ExportMetricsServiceRequest request,
        IngestionKeyCheck key)
    {
        var refused = accumulator.Accumulate(request);
        var result = pipeline.Accept(request, key);

        if (refused.Points == 0 || result.QueueFull)
        {
            return result;
        }

        var reason = result.RejectionReason is { } other ? $"{refused.Reason} {other}" : refused.Reason;

        return result with { Rejected = result.Rejected + refused.Points, RejectionReason = reason };
    }

    /// <summary>Adds the CORS headers when an app lists the request's origin.</summary>
    /// <returns><see langword="true"/> when the origin is allowed.</returns>
    private static async Task<bool> AllowCorsAsync(
        HttpContext context,
        IBrowserAppKeys keys,
        CancellationToken cancellationToken)
    {
        var origin = context.Request.Headers.Origin.ToString();
        var headers = context.Response.Headers;
        headers.Vary = "Origin";

        if (origin.Length == 0 || !await keys.AllowsOriginAsync(origin, cancellationToken))
        {
            return false;
        }

        headers.AccessControlAllowOrigin = origin;
        headers.AccessControlExposeHeaders = "Retry-After";

        return true;
    }

    /// <summary>How one signal is parsed, counted, filtered, queued, and answered.</summary>
    private sealed record Signal<TRequest, TResponse>(
        Func<string, TRequest> ParseJson,
        Func<byte[], TRequest> ParseProtobuf,
        Func<TRequest, int> Count,
        Action<TRequest, BrowserAppCheck> Scrub,
        Func<TRequest, IngestionKeyCheck, IngestResult> Accept,
        Func<IngestResult, TResponse> Respond)
    {
        /// <summary>Reads what the accepted request says, after it is queued; nothing for most signals.</summary>
        public Action<TRequest, BrowserAppCheck>? Observe { get; init; }
    }
}
