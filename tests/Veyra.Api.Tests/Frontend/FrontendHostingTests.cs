using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Veyra.Api.Tests.Frontend;

/// <summary>
/// The API serves the built frontend (ADR 0004): files from wwwroot, and index.html for the app's own routes.
/// </summary>
public sealed class FrontendHostingTests : IDisposable
{
    private readonly string _webRoot = Directory.CreateTempSubdirectory("veyra-wwwroot-").FullName;
    private readonly WebApplicationFactory<Program> _factory;

    public FrontendHostingTests()
    {
        File.WriteAllText(Path.Combine(_webRoot, "index.html"), "<!doctype html><title>Veyra</title>");
        Directory.CreateDirectory(Path.Combine(_webRoot, "assets"));
        File.WriteAllText(Path.Combine(_webRoot, "assets", "app.js"), "console.log('veyra');");

        _factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder => builder.UseWebRoot(_webRoot));
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/logs")]
    [InlineData("/keys")]
    public async Task AppRoute_Anonymous_ReturnsIndexHtml(string path)
    {
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri(path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("<title>Veyra</title>", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/services/orders-api/routes/GET%20%2Fv1.0%2Forders")]
    [InlineData("/services/orders-api/routes/GET%20%2Fexport.csv")]
    [InlineData("/services/orders.api/routes/POST%20%2Forders")]
    public async Task RoutePage_RouteWithADot_ReturnsIndexHtml(string path)
    {
        // A route's page is one encoded segment that may hold a dot (ADR 0058); a reload or a shared link must open
        // the app, not look for a file.
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri(path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("<title>Veyra</title>", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task StaticFile_Anonymous_IsServed()
    {
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri("/assets/app.js", UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/javascript", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal("console.log('veyra');", await response.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("br")]
    [InlineData("gzip")]
    public async Task StaticFile_AcceptsCompression_IsSentCompressed(string encoding)
    {
        // The app's bundle is over a megabyte as text; compressed it is about a quarter of that (VEY-119).
        File.WriteAllText(
            Path.Combine(_webRoot, "assets", "big.js"),
            string.Concat(Enumerable.Repeat("let x = 1;\n", 2000)));
        using var client = _factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri("/assets/big.js", UriKind.Relative));
        request.Headers.AcceptEncoding.ParseAdd(encoding);

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal([encoding], response.Content.Headers.ContentEncoding);
        Assert.True(response.Content.Headers.ContentLength is null or < 22_000);
    }

    [Fact]
    public async Task HashedAsset_Anonymous_IsCachedForAYear()
    {
        // Every file under /assets carries a hash of its content in its name, so a browser may keep it for good.
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri("/assets/app.js", UriKind.Relative));

        Assert.Equal("public, max-age=31536000, immutable", response.Headers.CacheControl?.ToString());
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/logs")]
    public async Task AppRoute_Anonymous_IsAskedForAgainEachTime(string path)
    {
        // index.html names the current bundle, so a browser must check it each time to see a new release at once.
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri(path, UriKind.Relative));

        Assert.Equal("no-cache", response.Headers.CacheControl?.ToString());
    }

    [Theory]
    [InlineData("/manifest.webmanifest", "application/manifest+json")]
    [InlineData("/favicon.ico", "image/x-icon")]
    [InlineData("/icon-192.png", "image/png")]
    public async Task AppIcon_Anonymous_IsServedWithItsType(string path, string type)
    {
        // The brand kit's icons and manifest (VEY-92): a browser asks for them before anyone signs in.
        File.WriteAllText(Path.Combine(_webRoot, path.TrimStart('/')), "icon");
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri(path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(type, response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task MissingFile_Anonymous_IsNotAnsweredWithTheApp()
    {
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri("/assets/missing.js", UriKind.Relative));

        // Deny by default: no endpoint matches, so an anonymous caller gets 401, never index.html as JavaScript.
        Assert.NotEqual(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/v1/does-not-exist")]
    [InlineData("/v1/metrics")]
    public async Task UnknownApiPath_IsNotAnsweredWithTheApp(string path)
    {
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri(path, UriKind.Relative));

        Assert.NotEqual(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task AppRoute_Always_SendsSecurityHeaders()
    {
        using var client = _factory.CreateClient();

        using var response = await client.GetAsync(new Uri("/logs", UriKind.Relative));

        var policy = string.Join(";", response.Headers.GetValues("Content-Security-Policy"));
        Assert.Contains("default-src 'self'", policy, StringComparison.Ordinal);
        Assert.Contains("frame-ancestors 'none'", policy, StringComparison.Ordinal);
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal("same-origin", Assert.Single(response.Headers.GetValues("Referrer-Policy")));
    }

    public void Dispose()
    {
        _factory.Dispose();
        Directory.Delete(_webRoot, recursive: true);
    }
}
