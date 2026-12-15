using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.ResponseCompression;
using Veyra.Access;
using Veyra.Agents;
using Veyra.Alerting;
using Veyra.Api;
using Veyra.Ingestion;
using Veyra.Mcp;
using Veyra.Query;
using Veyra.Storage;
using Veyra.Uptime;

var builder = WebApplication.CreateBuilder(args);

// Settings saved on the Settings screen win over appsettings.json and the environment, which give the first values
// (ADR 0017). Added last, before any module reads its section.
builder.Configuration.AddVeyraSavedSettings();

builder.Services
    .AddVeyraIngestion(builder.Configuration)
    .AddVeyraStorage(builder.Configuration)
    .AddVeyraQuery(builder.Configuration)
    .AddVeyraAlerting(builder.Configuration)
    .AddVeyraAccess(builder.Configuration)
    .AddVeyraAgents(builder.Configuration)
    .AddVeyraUptime(builder.Configuration)
    .AddVeyraMcp();

// Errors are answered as problem details (RFC 9457).
builder.Services.AddProblemDetails();

// The REST API uses controllers. Every module adds its controllers as an application part and registers how to
// build them, so the services behind them can stay internal to the module.
// Every request that changes state must carry the antiforgery header (ADR 0008).
builder.Services
    .AddControllers(options => options.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()))
    .AddApplicationPart(typeof(AccessServiceCollectionExtensions).Assembly)
    .AddApplicationPart(typeof(AlertingServiceCollectionExtensions).Assembly)
    .AddApplicationPart(typeof(QueryServiceCollectionExtensions).Assembly)
    .AddApplicationPart(typeof(AgentsServiceCollectionExtensions).Assembly)
    .AddApplicationPart(typeof(UptimeServiceCollectionExtensions).Assembly)
    .AddApplicationPart(typeof(McpServiceCollectionExtensions).Assembly)
    .AddControllersAsServices()
    .AddJsonOptions(options => options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));

// The antiforgery filter above lives in MVC's view features. Veyra renders no views; this only registers the filter.
builder.Services.AddMvcCore().AddViews();

// Behind Caddy, the client address and the original scheme arrive in X-Forwarded-* headers. They are believed only
// from the reverse proxy: by default loopback and the private networks, where Caddy reaches Veyra from; a proxy
// elsewhere is named in VEYRA_TRUSTED_PROXIES. Read once at startup, as the proxy is part of the installation.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
    TrustedProxies.Configure(options, builder.Configuration[TrustedProxies.ConfigurationKey]));

// The built frontend is sent compressed (VEY-119): its code is hundreds of kilobytes as text and about a quarter of
// that compressed. Only the app's own files are compressed, never the API's answers, so a secret in an answer can never be
// guessed from its compressed length (BREACH), even over HTTPS.
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
    options.MimeTypes = FrontendFiles.CompressedTypes;
});

var app = builder.Build();

// Bring the database schema up to date before the first request can arrive, then open first-run setup if needed.
// Without storage there are no users to check; /readyz reports the missing configuration instead.
if (await app.Services.MigrateVeyraStorageAsync(app.Lifetime.ApplicationStopping))
{
    await app.Services.PrepareVeyraAccessAsync(app.Lifetime.ApplicationStopping);

    // Ingestion keys can be issued now, so the built-in agent gets its own.
    await app.Services.PrepareVeyraAgentsAsync(app.Lifetime.ApplicationStopping);
}

app.UseForwardedHeaders();
app.UseExceptionHandler();

// Security headers on every response. The UI loads only its own scripts, styles, and API (ADR 0008). Inline styles
// are allowed because React sets style attributes; inline scripts are not.
app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers.ContentSecurityPolicy =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        + "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
    headers.XContentTypeOptions = "nosniff";
    headers["Referrer-Policy"] = "same-origin";

    await next(context);
});

// The built frontend from wwwroot (ADR 0004), served before authentication so the sign-in page can load, compressed
// and with the caching that suits each file (VEY-119).
app.UseResponseCompression();
app.UseStaticFiles(FrontendFiles.Options());

app.UseAuthentication();
app.UseVeyraAccessPreview();
app.UseAuthorization();
app.UseRateLimiter();

// Liveness: the process is up. It never checks dependencies, so a database outage does not restart the container.
app.MapGet("/healthz", () => Results.Ok(new { status = "ok" }))
    .WithName("Health")
    .AllowAnonymous();

// Readiness: the instance can serve requests, which today means PostgreSQL is reachable.
app.MapHealthChecks("/readyz", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains(StorageHealthChecks.ReadinessTag),
})
    .WithName("Ready")
    .AllowAnonymous();

app.MapControllers();

// OTLP receivers, for servers and for browsers. They check their keys themselves (ADR 0008, ADR 0038).
app.MapVeyraOtlp();

// OpAMP, where Veyra's agents poll for their configuration. It checks agent keys itself (ADR 0019).
app.MapVeyraAgents();

// MCP, where AI agents read Veyra with their agent keys; every tool only reads (ADR 0084).
app.MapVeyraMcp();

// Every other path is a route of the single-page app, except the API and OTLP for servers and browsers, which answer
// 404 for unknown paths.
// nonfile keeps paths with a file extension out: they belong to UseStaticFiles, and a missing file is a 404, not
// the app. Without it the fallback matches /assets/app.js first, and the static file middleware steps aside.
app.MapFallbackToFile("{*path:nonfile:regex(^(?!api/|v1/|browser/).*$)}", "index.html", FrontendFiles.Options())
    .AllowAnonymous();

// A route's own page names the route in one encoded segment, which may hold a dot, such as GET /v1.0/orders (ADR
// 0058); nonfile would take it for a file, so its address opens the app on its own.
app.MapFallbackToFile("services/{service}/routes/{*route}", "index.html", FrontendFiles.Options())
    .AllowAnonymous();

// The catch-all above does not match the empty path, so the start page gets its own route.
app.MapFallbackToFile("/", "index.html", FrontendFiles.Options())
    .AllowAnonymous();

await app.RunAsync();

/// <summary>Exposed so integration tests can host the application with WebApplicationFactory.</summary>
public partial class Program;
