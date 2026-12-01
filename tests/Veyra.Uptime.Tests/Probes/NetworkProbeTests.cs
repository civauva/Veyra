using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using Veyra.Uptime.Checks;
using Veyra.Uptime.Probes;

namespace Veyra.Uptime.Tests.Probes;

/// <summary>Runs each kind of check against listeners on this machine.</summary>
public sealed class NetworkProbeTests
{
    private static readonly DateTimeOffset _at = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    private static CheckSettings Check(string kind, string target, int timeout = 5) =>
        new("production", "Check", kind, target, null, kind == CheckKinds.Http ? "200-399" : null, null, null, 60,
            timeout, 2, true);

    [Fact]
    public async Task RunAsync_HttpAnsweringOk_IsUpWithItsResponseTime()
    {
        await using var server = await HttpServer.StartAsync("200 OK", "all good");

        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Http, server.Url), _at, default);

        Assert.True(outcome.Ok, outcome.Detail);
        Assert.Equal("Status 200", outcome.Detail);
        Assert.NotNull(outcome.Ms);
    }

    [Fact]
    public async Task RunAsync_HttpAnsweringAnError_IsDownWithTheStatus()
    {
        await using var server = await HttpServer.StartAsync("503 Service Unavailable", "busy");

        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Http, server.Url), _at, default);

        Assert.False(outcome.Ok);
        Assert.Equal("Status 503, expected 200-399", outcome.Detail);
    }

    [Fact]
    public async Task RunAsync_HttpRedirect_IsNotFollowedAndCountsWithinTheDefaultRange()
    {
        await using var server = await HttpServer.StartAsync(
            "301 Moved Permanently",
            "",
            "Location: http://169.254.169.254/");

        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Http, server.Url), _at, default);

        Assert.True(outcome.Ok, outcome.Detail);
    }

    [Theory]
    [InlineData("all good", true)]
    [InlineData("maintenance", false)]
    public async Task RunAsync_HttpKeyword_MustBeInTheBody(string body, bool ok)
    {
        await using var server = await HttpServer.StartAsync("200 OK", body);
        var check = Check(CheckKinds.Http, server.Url) with { Keyword = "good" };

        var outcome = await new NetworkProbe().RunAsync(check, _at, default);

        Assert.Equal(ok, outcome.Ok);

        if (!ok)
        {
            Assert.Equal("The answer does not hold \"good\".", outcome.Detail);
        }
    }

    [Fact]
    public async Task RunAsync_HttpThatNeverAnswers_TimesOut()
    {
        await using var server = await HttpServer.StartAsync(null, "");

        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Http, server.Url, timeout: 1), _at, default);

        Assert.False(outcome.Ok);
        Assert.Equal("No answer within 1 s.", outcome.Detail);
    }

    [Fact]
    public async Task RunAsync_HttpsWithTrustedCertificate_RecordsWhenItExpires()
    {
        var expires = DateTimeOffset.UtcNow.AddDays(20);
        await using var server = await HttpServer.StartAsync("200 OK", "secure", certificateExpires: expires);

        var outcome = await new NetworkProbe(trustEveryCertificate: true)
            .RunAsync(Check(CheckKinds.Http, server.Url), _at, default);

        Assert.True(outcome.Ok, outcome.Detail);
        Assert.NotNull(outcome.CertificateExpiresAt);
        Assert.InRange(outcome.CertificateExpiresAt.Value, expires.AddMinutes(-1), expires.AddMinutes(1));
    }

    [Fact]
    public async Task RunAsync_HttpsWithUntrustedCertificate_IsDownAndSaysWhy()
    {
        await using var server = await HttpServer.StartAsync(
            "200 OK",
            "secure",
            certificateExpires: DateTimeOffset.UtcNow.AddDays(20));

        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Http, server.Url), _at, default);

        Assert.False(outcome.Ok);
        Assert.StartsWith("The certificate is not trusted", outcome.Detail, StringComparison.Ordinal);
        Assert.NotNull(outcome.CertificateExpiresAt);
    }

    [Fact]
    public async Task RunAsync_LinkLocalAddress_IsRefusedWithoutConnecting()
    {
        var outcome = await new NetworkProbe().RunAsync(
            Check(CheckKinds.Http, "http://169.254.169.254/latest/meta-data/"),
            _at,
            default);

        Assert.False(outcome.Ok);
        Assert.Equal(AddressGuard.Refused, outcome.Detail);
    }

    [Fact]
    public async Task RunAsync_TcpPortListening_IsUp()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;

        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Tcp, $"127.0.0.1:{port}"), _at, default);

        Assert.True(outcome.Ok, outcome.Detail);
    }

    [Fact]
    public async Task RunAsync_TcpPortClosed_IsDown()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();

        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Tcp, $"127.0.0.1:{port}"), _at, default);

        Assert.False(outcome.Ok);
        Assert.NotNull(outcome.Detail);
    }

    [Fact]
    public async Task RunAsync_DnsNameThatResolves_IsUpWithItsAddresses()
    {
        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Dns, "localhost"), _at, default);

        Assert.True(outcome.Ok, outcome.Detail);
        Assert.Contains("127.0.0.1", outcome.Detail ?? "", StringComparison.Ordinal);
    }

    [Fact]
    public async Task RunAsync_DnsNotTheExpectedAddress_IsDown()
    {
        var check = Check(CheckKinds.Dns, "localhost") with { ExpectAddress = "203.0.113.10" };

        var outcome = await new NetworkProbe().RunAsync(check, _at, default);

        Assert.False(outcome.Ok);
        Assert.StartsWith("Resolved to", outcome.Detail, StringComparison.Ordinal);
    }

    [Fact]
    public async Task RunAsync_DnsNameThatDoesNotExist_IsDown()
    {
        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Dns, "nothing.invalid"), _at, default);

        Assert.False(outcome.Ok);
    }

    [Fact]
    public async Task RunAsync_PingThisMachine_IsUp()
    {
        var outcome = await new NetworkProbe().RunAsync(Check(CheckKinds.Ping, "127.0.0.1"), _at, default);

        Assert.True(outcome.Ok, outcome.Detail);
        Assert.NotNull(outcome.Ms);
    }

    /// <summary>
    /// A server on this machine that answers every request with one status and body, over TLS when given a
    /// certificate's expiry, or never answers when given no status.
    /// </summary>
    private sealed class HttpServer : IAsyncDisposable
    {
        private readonly TcpListener _listener;

        private readonly CancellationTokenSource _stop = new();

        private readonly Task _serving;

        private HttpServer(TcpListener listener, string? status, string body, string? header, X509Certificate2? tls)
        {
            _listener = listener;
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            Url = $"{(tls is null ? "http" : "https")}://localhost:{port}/health";
            _serving = ServeAsync(status, body, header, tls);
        }

        public string Url { get; }

        public static Task<HttpServer> StartAsync(
            string? status,
            string body,
            string? header = null,
            DateTimeOffset? certificateExpires = null)
        {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();

            var tls = certificateExpires is { } expires ? Certificate(expires) : null;

            return Task.FromResult(new HttpServer(listener, status, body, header, tls));
        }

        public async ValueTask DisposeAsync()
        {
            await _stop.CancelAsync();
            _listener.Stop();

            try
            {
                await _serving;
            }
            catch (OperationCanceledException)
            {
            }
            catch (SocketException)
            {
            }
            catch (ObjectDisposedException)
            {
            }

            _stop.Dispose();
        }

        private static X509Certificate2 Certificate(DateTimeOffset expires)
        {
            using var key = RSA.Create(2048);
            var request = new CertificateRequest(
                "CN=localhost",
                key,
                HashAlgorithmName.SHA256,
                RSASignaturePadding.Pkcs1);
            var names = new SubjectAlternativeNameBuilder();
            names.AddDnsName("localhost");
            request.CertificateExtensions.Add(names.Build());

            using var created = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), expires);

            // Windows' TLS needs the key in a store it can open, which a PFX round trip gives.
            return X509CertificateLoader.LoadPkcs12(created.Export(X509ContentType.Pfx), null);
        }

        private async Task ServeAsync(string? status, string body, string? header, X509Certificate2? tls)
        {
            while (!_stop.IsCancellationRequested)
            {
                var client = await _listener.AcceptTcpClientAsync(_stop.Token);
                _ = AnswerAsync(client, status, body, header, tls);
            }
        }

        private async Task AnswerAsync(
            TcpClient client,
            string? status,
            string body,
            string? header,
            X509Certificate2? tls)
        {
            using (client)
            {
                try
                {
                    Stream stream = client.GetStream();

                    if (tls is not null)
                    {
                        var secure = new SslStream(stream);
                        await secure.AuthenticateAsServerAsync(tls);
                        stream = secure;
                    }

                    var buffer = new byte[4096];
                    _ = await stream.ReadAsync(buffer, _stop.Token);

                    if (status is null)
                    {
                        await Task.Delay(Timeout.Infinite, _stop.Token);
                    }

                    var bytes = Encoding.UTF8.GetBytes(body);
                    var extra = header is null ? "" : header + "\r\n";
                    var head = $"HTTP/1.1 {status}\r\nContent-Length: {bytes.Length}\r\n" +
                        $"{extra}Connection: close\r\n\r\n";

                    await stream.WriteAsync(Encoding.ASCII.GetBytes(head), _stop.Token);
                    await stream.WriteAsync(bytes, _stop.Token);
                    await stream.FlushAsync(_stop.Token);
                }
                catch (Exception exception) when (exception is IOException or OperationCanceledException
                    or System.Security.Authentication.AuthenticationException)
                {
                }
            }
        }
    }
}
