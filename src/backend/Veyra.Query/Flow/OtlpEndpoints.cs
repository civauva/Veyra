using Microsoft.Extensions.Configuration;

namespace Veyra.Query.Flow;

/// <summary>Says which ports Veyra listens on for OTLP, from Kestrel's endpoints (ADR 0045).</summary>
internal static class OtlpEndpoints
{
    /// <summary>Describes the OTLP endpoints, such as "HTTP 4318 · gRPC 4317".</summary>
    /// <param name="configuration">The configuration with <c>Kestrel:Endpoints</c>.</param>
    /// <returns>The description, or <see langword="null"/> when neither endpoint is set.</returns>
    public static string? Describe(IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);

        var parts = new[] { ("HTTP", "OtlpHttp"), ("gRPC", "OtlpGrpc") }
            .Select(endpoint => (endpoint.Item1, Port: Port(configuration[$"Kestrel:Endpoints:{endpoint.Item2}:Url"])))
            .Where(endpoint => endpoint.Port is not null)
            .Select(endpoint => $"{endpoint.Item1} {endpoint.Port}")
            .ToList();

        return parts.Count == 0 ? null : string.Join(" · ", parts);
    }

    // "http://+:4318" is not a URI .NET parses, so the port is read after the last colon.
    private static string? Port(string? url)
    {
        var colon = url?.LastIndexOf(':') ?? -1;
        var port = colon < 0 ? null : url![(colon + 1)..].TrimEnd('/');

        return port is { Length: > 0 } && port.All(char.IsAsciiDigit) ? port : null;
    }
}
