using System.IO.Compression;
using System.Net.Http.Headers;
using Microsoft.AspNetCore.Http;

namespace Veyra.Ingestion.Otlp;

/// <summary>
/// What the OTLP/HTTP endpoints share: the sender's key from <c>Authorization: Bearer</c>, and the body, read up to a
/// limit.
/// </summary>
internal static class OtlpHttpBodies
{
    /// <summary>The OTLP protobuf media type.</summary>
    public const string Protobuf = "application/x-protobuf";

    /// <summary>The OTLP JSON media type.</summary>
    public const string Json = "application/json";

    /// <summary>The key in the request's <c>Authorization: Bearer</c> header.</summary>
    /// <param name="request">The request.</param>
    /// <returns>The key, or an empty string without one.</returns>
    public static string BearerToken(HttpRequest request) =>
        AuthenticationHeaderValue.TryParse(request.Headers.Authorization, out var header)
        && string.Equals(header.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase)
            ? header.Parameter ?? string.Empty
            : string.Empty;

    /// <summary>The request's media type, when it is one OTLP uses.</summary>
    /// <param name="request">The request.</param>
    /// <returns><see cref="Protobuf"/>, <see cref="Json"/>, or <see langword="null"/> for anything else.</returns>
    public static string? MediaType(HttpRequest request)
    {
        var mediaType = MediaTypeHeaderValue.TryParse(request.ContentType, out var parsed) ? parsed.MediaType : null;

        return mediaType is Protobuf or Json ? mediaType : null;
    }

    /// <summary>Reads the body, decompressing gzip, and stops at the size limit.</summary>
    /// <remarks>The limit applies after decompression, so a small gzip bomb cannot expand into gigabytes.</remarks>
    /// <param name="request">The request.</param>
    /// <param name="maxBytes">The most bytes the body may have.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The bytes, or <see langword="null"/> when the body is larger than the limit.</returns>
    public static async Task<byte[]?> ReadAsync(HttpRequest request, int maxBytes, CancellationToken cancellationToken)
    {
        var gzip = string.Equals(request.Headers.ContentEncoding, "gzip", StringComparison.OrdinalIgnoreCase);
        await using var source = gzip ? new GZipStream(request.Body, CompressionMode.Decompress) : request.Body;
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;

        while ((read = await source.ReadAsync(chunk, cancellationToken)) > 0)
        {
            if (buffer.Length + read > maxBytes)
            {
                return null;
            }

            buffer.Write(chunk, 0, read);
        }

        return buffer.ToArray();
    }
}
