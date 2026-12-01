using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Security;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using Veyra.Uptime.Checks;

namespace Veyra.Uptime.Probes;

/// <summary>
/// Runs the network checks from Veyra's own server (ADR 0049): HTTP(S), TCP, DNS, and ping. Every run reports what
/// it found; none throws for a target that fails.
/// </summary>
/// <remarks>
/// Each HTTP run opens a connection of its own, so its time includes the connection and the TLS handshake, as a
/// visitor's first request would. Redirects are not followed, and nothing connects to a link-local address.
/// </remarks>
/// <param name="trustEveryCertificate">
/// Accepts any server certificate. Only tests set it, to read a self-signed certificate's expiry.
/// </param>
internal sealed class NetworkProbe(bool trustEveryCertificate = false)
{
    /// <summary>How much of an HTTP answer's body is searched for the expected text.</summary>
    public const int BodyLimit = 64 * 1024;

    private static readonly string _userAgent =
        $"Veyra-Uptime/{typeof(NetworkProbe).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()
            ?.InformationalVersion.Split('+')[0] ?? "0"}";

    /// <summary>Runs one check.</summary>
    /// <param name="check">What to check and how.</param>
    /// <param name="at">When the run starts, which its result keeps.</param>
    /// <param name="cancellationToken">Cancels the run when Veyra stops.</param>
    /// <returns>What the run found.</returns>
    /// <exception cref="OperationCanceledException">Veyra is stopping.</exception>
    public async Task<RunOutcome> RunAsync(CheckSettings check, DateTimeOffset at, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(check);

        var timeout = TimeSpan.FromSeconds(check.TimeoutSeconds);
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(timeout);

        var watch = Stopwatch.StartNew();

        try
        {
            return check.Kind switch
            {
                CheckKinds.Http => await HttpAsync(check, at, watch, timeout, limit.Token),
                CheckKinds.Tcp => await TcpAsync(check, at, watch, limit.Token),
                CheckKinds.Dns => await DnsAsync(check, at, watch, limit.Token),
                CheckKinds.Ping => await PingAsync(check, at, timeout, limit.Token),
                _ => Failed(at, $"Veyra does not run {check.Kind} checks itself."),
            };
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return Failed(
                at,
                string.Create(CultureInfo.InvariantCulture, $"No answer within {check.TimeoutSeconds} s."));
        }
        catch (RefusedAddressException)
        {
            return Failed(at, AddressGuard.Refused);
        }
        catch (SocketException exception)
        {
            return Failed(at, Words(exception));
        }
    }

    private async Task<RunOutcome> HttpAsync(
        CheckSettings check,
        DateTimeOffset at,
        Stopwatch watch,
        TimeSpan timeout,
        CancellationToken cancellationToken)
    {
        DateTimeOffset? expires = null;
        string? untrusted = null;

        using var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            PooledConnectionLifetime = TimeSpan.Zero,
            ConnectTimeout = timeout,
            ConnectCallback = (context, token) => ConnectAsync(context.DnsEndPoint, token),
            SslOptions = new SslClientAuthenticationOptions
            {
                RemoteCertificateValidationCallback = (_, certificate, _, errors) =>
                {
                    if (certificate is X509Certificate2 read)
                    {
                        expires = new DateTimeOffset(read.NotAfter.ToUniversalTime(), TimeSpan.Zero);
                    }

                    if (errors == SslPolicyErrors.None || trustEveryCertificate)
                    {
                        return true;
                    }

                    untrusted = Words(errors);

                    return false;
                },
            },
        };

        using var client = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        using var request = new HttpRequestMessage(HttpMethod.Get, check.Target);
        request.Headers.UserAgent.ParseAdd(_userAgent);

        HttpResponseMessage response;

        try
        {
            response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        }
        catch (HttpRequestException exception)
        {
            if (untrusted is not null)
            {
                return Failed(at, $"The certificate is not trusted: {untrusted}.") with
                {
                    CertificateExpiresAt = expires,
                };
            }

            return Failed(at, Words(exception));
        }

        using (response)
        {
            var status = (int)response.StatusCode;
            var range = StatusRange.TryParse(check.ExpectStatus, out var parsed)
                ? parsed
                : new StatusRange(200, 399);

            if (!range.Contains(status))
            {
                return new RunOutcome(
                    false,
                    at,
                    Ms(watch),
                    string.Create(CultureInfo.InvariantCulture, $"Status {status}, expected {range}"),
                    expires);
            }

            if (check.Keyword is { } keyword)
            {
                var body = await ReadBodyAsync(response, cancellationToken);

                if (!body.Contains(keyword, StringComparison.Ordinal))
                {
                    return new RunOutcome(false, at, Ms(watch), $"The answer does not hold \"{keyword}\".", expires);
                }
            }

            return new RunOutcome(
                true,
                at,
                Ms(watch),
                string.Create(CultureInfo.InvariantCulture, $"Status {status}"),
                expires);
        }
    }

    private static async Task<RunOutcome> TcpAsync(
        CheckSettings check,
        DateTimeOffset at,
        Stopwatch watch,
        CancellationToken cancellationToken)
    {
        if (!CheckRules.TrySplitHostAndPort(check.Target, out var host, out var port))
        {
            return Failed(at, "The target is not a host and a port.");
        }

        await using var stream = await ConnectAsync(new DnsEndPoint(host, port), cancellationToken);

        return new RunOutcome(true, at, Ms(watch), null, null);
    }

    private static async Task<RunOutcome> DnsAsync(
        CheckSettings check,
        DateTimeOffset at,
        Stopwatch watch,
        CancellationToken cancellationToken)
    {
        var addresses = await Dns.GetHostAddressesAsync(check.Target, cancellationToken);
        var ms = Ms(watch);

        if (addresses.Length == 0)
        {
            return Failed(at, "The name has no address.");
        }

        var listed = string.Join(", ", addresses.Take(3).Select(address => address.ToString()));

        if (check.ExpectAddress is { } expected
            && IPAddress.TryParse(expected, out var wanted)
            && !addresses.Any(address => address.Equals(wanted)))
        {
            return new RunOutcome(false, at, ms, $"Resolved to {listed}, not {expected}.", null);
        }

        return new RunOutcome(true, at, ms, listed, null);
    }

    private static async Task<RunOutcome> PingAsync(
        CheckSettings check,
        DateTimeOffset at,
        TimeSpan timeout,
        CancellationToken cancellationToken)
    {
        var address = (await AllowedAsync(check.Target, cancellationToken))[0];

        using var ping = new Ping();
        PingReply reply;

        try
        {
            reply = await ping.SendPingAsync(address, timeout, cancellationToken: cancellationToken);
        }
        catch (PingException exception)
        {
            return Failed(at, $"Veyra could not send a ping: {exception.InnerException?.Message ?? exception.Message}");
        }

        return reply.Status == IPStatus.Success
            ? new RunOutcome(true, at, (int)reply.RoundtripTime, null, null)
            : Failed(at, reply.Status == IPStatus.TimedOut
                ? string.Create(CultureInfo.InvariantCulture, $"No answer within {check.TimeoutSeconds} s.")
                : $"The ping failed: {reply.Status}.");
    }

    /// <summary>Opens a TCP connection to the first address of a name that a check may reach.</summary>
    private static async ValueTask<Stream> ConnectAsync(DnsEndPoint endPoint, CancellationToken cancellationToken)
    {
        var addresses = await AllowedAsync(endPoint.Host, cancellationToken);
        var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };

        try
        {
            await socket.ConnectAsync(addresses, endPoint.Port, cancellationToken);

            return new NetworkStream(socket, ownsSocket: true);
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Resolves a host and keeps the addresses a check may reach, which also stops a name moving to one.
    /// </summary>
    private static async Task<IPAddress[]> AllowedAsync(string host, CancellationToken cancellationToken)
    {
        var addresses = IPAddress.TryParse(host.Trim('[', ']'), out var given)
            ? [given]
            : await Dns.GetHostAddressesAsync(host, cancellationToken);
        var allowed = addresses.Where(address => !AddressGuard.IsRefused(address)).ToArray();

        return allowed.Length > 0 ? allowed : throw new RefusedAddressException();
    }

    private static async Task<string> ReadBodyAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        var buffer = new byte[BodyLimit];
        var read = 0;

        while (read < buffer.Length)
        {
            var count = await stream.ReadAsync(buffer.AsMemory(read), cancellationToken);

            if (count == 0)
            {
                break;
            }

            read += count;
        }

        return Encoding.UTF8.GetString(buffer, 0, read);
    }

    private static int Ms(Stopwatch watch) => (int)Math.Min(int.MaxValue, watch.ElapsedMilliseconds);

    private static RunOutcome Failed(DateTimeOffset at, string detail) => new(false, at, null, detail, null);

    private static string Words(HttpRequestException exception) => exception.InnerException switch
    {
        RefusedAddressException => AddressGuard.Refused,
        SocketException socket => Words(socket),
        AuthenticationException tls => $"The secure connection failed: {tls.Message}",
        _ => exception.Message,
    };

    private static string Words(SocketException exception) => exception.SocketErrorCode switch
    {
        SocketError.ConnectionRefused => "The connection was refused.",
        SocketError.HostNotFound or SocketError.NoData => "The name does not resolve.",
        SocketError.TimedOut => "The connection timed out.",
        SocketError.HostUnreachable or SocketError.NetworkUnreachable => "The host cannot be reached.",
        _ => exception.Message,
    };

    private static string Words(SslPolicyErrors errors)
    {
        var reasons = new List<string>();

        if (errors.HasFlag(SslPolicyErrors.RemoteCertificateNameMismatch))
        {
            reasons.Add("it is for another name");
        }

        if (errors.HasFlag(SslPolicyErrors.RemoteCertificateChainErrors))
        {
            reasons.Add("its chain does not lead to a trusted authority, or it has expired");
        }

        if (errors.HasFlag(SslPolicyErrors.RemoteCertificateNotAvailable))
        {
            reasons.Add("the server sent none");
        }

        return string.Join("; ", reasons);
    }

    /// <summary>Every address of a target is one a check may not reach.</summary>
    private sealed class RefusedAddressException : Exception
    {
        public RefusedAddressException()
            : base(AddressGuard.Refused)
        {
        }
    }
}
