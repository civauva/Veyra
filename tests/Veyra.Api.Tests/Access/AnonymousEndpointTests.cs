using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace Veyra.Api.Tests.Access;

/// <summary>
/// Guards ADR 0008's "deny by default": only a known, short list of endpoints may be reached without signing in.
/// A new anonymous endpoint fails this test until it is added here on purpose.
/// </summary>
public class AnonymousEndpointTests(WebApplicationFactory<Program> factory)
    : IClassFixture<WebApplicationFactory<Program>>
{
    private static readonly string[] _allowed =
    [
        "GET /healthz",
        // Health checks answer any method; they reveal nothing beyond healthy or not.
        "ANY /readyz",
        "GET /api/v1/setup",
        "POST /api/v1/setup",
        "POST /api/v1/session",
        // Single sign-on starts and ends before anyone is signed in; the provider proves who comes back (VEY-13).
        "GET /api/v1/session/provider",
        "GET /api/v1/session/provider/start",
        "GET /api/v1/session/provider/complete",
        // OTLP checks ingestion keys itself, not sessions.
        "POST /v1/logs",
        "POST /v1/metrics",
        "POST /v1/traces",
        // Browser apps send with their send keys, which the endpoints check themselves; a preflight carries no key
        // and is answered from the apps' sites (ADR 0038).
        "POST /browser/v1/logs",
        "POST /browser/v1/metrics",
        "POST /browser/v1/traces",
        "OPTIONS /browser/v1/logs",
        "OPTIONS /browser/v1/metrics",
        "OPTIONS /browser/v1/traces",
        // The same preflight on the address every sender uses (ADR 0087).
        "OPTIONS /v1/logs",
        "OPTIONS /v1/metrics",
        "OPTIONS /v1/traces",
        // Which clicks to trace (ADR 0086), read with the same send key.
        "GET /browser/v1/config",
        "OPTIONS /browser/v1/config",
        "GET /v1/config",
        "OPTIONS /v1/config",
        // OpAMP checks agent keys itself (ADR 0019).
        "POST /v1/opamp",
        // Installers in other networks: the scripts, and the one-time code as the credential (VEY-40).
        "GET /v1/agents/install.ps1",
        "GET /v1/agents/install.sh",
        "POST /v1/agents/enroll",
        "POST /opentelemetry.proto.collector.logs.v1.LogsService/Export",
        "POST /opentelemetry.proto.collector.metrics.v1.MetricsService/Export",
        "POST /opentelemetry.proto.collector.trace.v1.TraceService/Export",
        // The single-page app: index.html for its own routes, never for the API or OTLP, for servers or browsers.
        "GET /",
        "HEAD /",
        "GET /{*path:nonfile:regex(^(?!api/|v1/|browser/).*$)}",
        "HEAD /{*path:nonfile:regex(^(?!api/|v1/|browser/).*$)}",
        // A route's page names its route in the last segment, which may hold a dot, so it is the app's page, not a
        // file (ADR 0058).
        "GET /services/{service}/routes/{*route}",
        "HEAD /services/{service}/routes/{*route}",
    ];

    [Fact]
    public void Endpoints_AllowingAnonymousAccess_AreExactlyTheAllowedOnes()
    {
        var anonymous = factory.Services
            .GetRequiredService<EndpointDataSource>()
            .Endpoints
            .OfType<RouteEndpoint>()
            .Where(endpoint => endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null)
            .SelectMany(endpoint => Methods(endpoint)
                .Select(method => $"{method} /{endpoint.RoutePattern.RawText!.TrimStart('/')}"))
            .Order(StringComparer.Ordinal)
            .ToList();

        Assert.Equal(_allowed.Order(StringComparer.Ordinal), anonymous);
    }

    private static IEnumerable<string> Methods(RouteEndpoint endpoint) =>
        endpoint.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? ["ANY"];
}
