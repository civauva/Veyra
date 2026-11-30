using Microsoft.Extensions.Caching.Memory;

namespace Veyra.Query.Code;

/// <summary>
/// Keeps files read from repositories for ten minutes, up to 32 MB in all (ADR 0034), so stepping through the records
/// of one failure reads each file once. A changed code source has a new change time, so its files are read again.
/// </summary>
internal sealed class CodeFileCache : IDisposable
{
    /// <summary>The most text the cache holds, counted in characters.</summary>
    public const long Capacity = 32L * 1024 * 1024;

    private static readonly TimeSpan _lifetime = TimeSpan.FromMinutes(10);

    private readonly MemoryCache _files = new(new MemoryCacheOptions { SizeLimit = Capacity });

    /// <summary>Finds a file read before.</summary>
    /// <param name="source">The code source it was read through.</param>
    /// <param name="revision">The revision it was read at.</param>
    /// <param name="path">Its path in the repository.</param>
    /// <returns>Its text, or <see langword="null"/>.</returns>
    public string? Find(CodeSource source, string revision, string path) =>
        _files.TryGetValue(Key(source, revision, path), out string? text) ? text : null;

    /// <summary>Keeps a file that was read.</summary>
    /// <param name="source">The code source it was read through.</param>
    /// <param name="revision">The revision it was read at.</param>
    /// <param name="path">Its path in the repository.</param>
    /// <param name="text">Its text.</param>
    public void Keep(CodeSource source, string revision, string path, string text)
    {
        ArgumentNullException.ThrowIfNull(text);

        _files.Set(
            Key(source, revision, path),
            text,
            new MemoryCacheEntryOptions
            {
                Size = Math.Max(1, text.Length),
                AbsoluteExpirationRelativeToNow = _lifetime,
            });
    }

    /// <inheritdoc />
    public void Dispose() => _files.Dispose();

    private static string Key(CodeSource source, string revision, string path) =>
        $"{source.Id:N}|{source.UpdatedAt.UtcTicks}|{revision}|{path}";
}
