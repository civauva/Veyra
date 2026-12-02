using System.Buffers.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Veyra.Core.Traces;

/// <summary>
/// Where the next page of the trace list starts: after this root span, in the order it was read in (keyset paging,
/// ADR 0014, VEY-165). It holds the last row's keys of every order, and names its order, so a token of one order never
/// continues another.
/// </summary>
/// <param name="Sort">The order the page was read in.</param>
/// <param name="Start">When the last root span of the page started.</param>
/// <param name="TraceId">Its trace ID in lower-case hex.</param>
/// <param name="SpanId">Its span ID in lower-case hex, which orders roots that are otherwise alike.</param>
/// <param name="Duration">How long it took, to the microsecond as stored.</param>
/// <param name="Failed">Whether it failed.</param>
/// <param name="Text">
/// Its name or its service, when the order is by one of them; otherwise <see langword="null"/>.
/// </param>
/// <param name="Spans">How many spans its trace has, when the order is by them; otherwise 0.</param>
public sealed partial record TraceListCursor(
    TraceSort Sort,
    DateTimeOffset Start,
    string TraceId,
    string SpanId,
    TimeSpan Duration,
    bool Failed,
    string? Text,
    int Spans)
{
    /// <summary>Encodes the cursor as an opaque, URL-safe token.</summary>
    /// <returns>The token.</returns>
    public string Encode() =>
        Base64Url.EncodeToString(JsonSerializer.SerializeToUtf8Bytes(
            new Token(
                Sort.Value,
                Start.UtcTicks,
                TraceId,
                SpanId,
                (long)Duration.TotalMicroseconds,
                Failed,
                Text,
                Spans),
            TokenJson.Default.Token));

    /// <summary>Decodes a token made by <see cref="Encode"/> for the given order.</summary>
    /// <param name="token">The token from the client.</param>
    /// <param name="sort">The order the client asks for, which the token must have been made in.</param>
    /// <param name="cursor">The cursor, when the token is valid.</param>
    /// <returns>Whether the token is valid for the order.</returns>
    public static bool TryDecode(string token, TraceSort sort, out TraceListCursor? cursor)
    {
        ArgumentNullException.ThrowIfNull(token);
        ArgumentNullException.ThrowIfNull(sort);

        cursor = null;
        Token? read;

        try
        {
            read = JsonSerializer.Deserialize(Base64Url.DecodeFromChars(token), TokenJson.Default.Token);
        }
        catch (Exception exception) when (exception is FormatException or JsonException)
        {
            // Not base64url, or not the JSON this type writes: treated like any other invalid token.
            return false;
        }

        var textual = sort.Key is TraceSortKey.Name or TraceSortKey.Service;

        if (read is null
            || read.Order != sort.Value
            || read.Start is < 0 or > 3155378975999999999
            || read.Duration < 0
            || read.Duration > TimeSpan.MaxValue.Ticks / TimeSpan.TicksPerMicrosecond
            || read.Spans < 0
            || !IsHex(read.TraceId, 32)
            || !IsHex(read.SpanId, 16)
            || textual != (read.Text is not null))
        {
            return false;
        }

        cursor = new TraceListCursor(
            sort,
            new DateTimeOffset(read.Start, TimeSpan.Zero),
            read.TraceId!,
            read.SpanId!,
            TimeSpan.FromMicroseconds(read.Duration),
            read.Failed,
            read.Text,
            read.Spans);

        return true;
    }

    private static bool IsHex(string? text, int length) =>
        text?.Length == length && text.All(char.IsAsciiHexDigitLower);

    /// <summary>The token as JSON, with short names, so it stays short in the address.</summary>
    internal sealed record Token(
        [property: JsonPropertyName("o")] string Order,
        [property: JsonPropertyName("s")] long Start,
        [property: JsonPropertyName("t")] string? TraceId,
        [property: JsonPropertyName("i")] string? SpanId,
        [property: JsonPropertyName("d")] long Duration,
        [property: JsonPropertyName("f")] bool Failed,
        [property: JsonPropertyName("x")] string? Text,
        [property: JsonPropertyName("n")] int Spans);

    /// <summary>The token's serializer, made at build time.</summary>
    [JsonSerializable(typeof(Token))]
    [JsonSourceGenerationOptions(DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
    internal sealed partial class TokenJson : JsonSerializerContext;
}
