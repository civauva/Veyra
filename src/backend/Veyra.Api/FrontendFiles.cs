using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;

namespace Veyra.Api;

/// <summary>
/// How the built frontend in wwwroot is served (ADR 0004): which of its files are sent compressed, and how long a
/// browser may keep each (VEY-119).
/// </summary>
public static class FrontendFiles
{
    /// <summary>
    /// The content types sent compressed: the app's scripts, styles, page, and text icons. Fonts and images are
    /// compressed already, and the API's JSON is left alone (see Program.cs).
    /// </summary>
    public static readonly IReadOnlyList<string> CompressedTypes =
    [
        "text/javascript",
        "application/javascript",
        "text/css",
        "text/html",
        "image/svg+xml",
        "application/manifest+json",
    ];

    // Vite names every file under /assets after a hash of its content: a new release brings new names, so a browser
    // may keep these for good.
    private const string _forGood = "public, max-age=31536000, immutable";

    // Everything else, index.html above all, names the current bundle: a browser checks it each time, cheaply with its
    // ETag, so a new release shows at once.
    private const string _checkEachTime = "no-cache";

    /// <summary>The options of the static files and of the app's fallback to index.html.</summary>
    /// <returns>Options that set each file's Cache-Control.</returns>
    public static StaticFileOptions Options() => new()
    {
        OnPrepareResponse = context =>
            context.Context.Response.Headers[HeaderNames.CacheControl] =
                context.Context.Request.Path.StartsWithSegments("/assets", StringComparison.Ordinal)
                    ? _forGood
                    : _checkEachTime,
    };
}
