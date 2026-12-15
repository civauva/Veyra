namespace Veyra.Query.Code;

/// <summary>
/// Turns the file a stack frame names into a path in the service's repository (ADR 0034). The file comes from
/// telemetry, which anyone with an ingestion key can write, so the result is always a plain relative path inside the
/// repository: the build machine's prefix is stripped, and a path that is absolute or climbs with <c>..</c> is refused.
/// </summary>
internal static class CodePaths
{
    /// <summary>The longest path the server reads; longer ones are not real files.</summary>
    public const int MaxLength = 1_000;

    // The source files the OpenTelemetry SDKs' stack frames name, in the languages they cover.
    private static readonly HashSet<string> _codeExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".cs", ".vb", ".fs", ".cshtml", ".razor",
        ".java", ".kt", ".kts", ".scala", ".groovy",
        ".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx", ".vue", ".svelte",
        ".py", ".rb", ".php", ".go", ".rs", ".swift", ".m", ".mm",
        ".c", ".cc", ".cpp", ".cxx", ".h", ".hpp", ".ex", ".exs", ".erl", ".dart", ".lua", ".pl",
    };

    /// <summary>Turns a frame's file into a path in the repository.</summary>
    /// <param name="file">The file as the trace names it, such as <c>D:\Build\src\Settings.cs</c>.</param>
    /// <param name="method">
    /// The frame's method, such as <c>com.shop.orders.OrderService.place</c>; it gives a Java file its folders, since
    /// Java traces name the file alone.
    /// </param>
    /// <param name="tracePrefix">The build machine's folder in front of the repository's paths, or empty.</param>
    /// <param name="repositoryFolder">The folder in the repository the paths start in, or empty.</param>
    /// <returns>The path, with forward slashes and no leading slash, such as <c>src/Settings.cs</c>.</returns>
    /// <exception cref="CodeValidationException">The file lies outside the repository.</exception>
    public static string InRepository(string file, string? method, string tracePrefix, string repositoryFolder)
    {
        ArgumentNullException.ThrowIfNull(file);
        ArgumentNullException.ThrowIfNull(tracePrefix);
        ArgumentNullException.ThrowIfNull(repositoryFolder);

        var path = Slashes(file.Trim());

        if (path.Length == 0 || path.Length > MaxLength)
        {
            throw new CodeValidationException("The frame names no file Veyra can read.");
        }

        var prefix = Slashes(tracePrefix.Trim()).TrimEnd('/');

        if (prefix.Length > 0)
        {
            // Windows paths are not case sensitive, and the build machine may spell its drive either way.
            if (!path.StartsWith(prefix + "/", StringComparison.OrdinalIgnoreCase))
            {
                throw new CodeValidationException(
                    $"The file {file} is not under the code source's path prefix {tracePrefix}.");
            }

            path = path[(prefix.Length + 1)..];
        }
        else if (!path.Contains('/', StringComparison.Ordinal) && PackageOf(method) is { } package)
        {
            path = $"{package}/{path}";
        }

        if (IsRooted(path))
        {
            throw new CodeValidationException(
                $"The file {file} is outside the repository; set the code source's path prefix to the folder the "
                + "build machine puts in front of it.");
        }

        var folder = Slashes(repositoryFolder.Trim()).Trim('/');
        var joined = folder.Length == 0 ? path : $"{folder}/{path}";
        var steps = joined.Split('/');

        if (steps.Any(step => step is "" or "." or ".."))
        {
            throw new CodeValidationException($"The file {file} does not name a plain path in the repository.");
        }

        // A stack frame is always in code, never in settings, keys, or environment files, so only code is read: the
        // path comes from telemetry, and the server reads with the code source's token (VEY-245).
        if (!_codeExtensions.Contains(Path.GetExtension(joined)))
        {
            throw new CodeValidationException($"The file {file} is not code, so Veyra does not read it.");
        }

        return joined;
    }

    /// <summary>
    /// A Java method's package as folders: <c>com.shop.orders.OrderService.place</c> is <c>com/shop/orders</c>.
    /// </summary>
    private static string? PackageOf(string? method)
    {
        if (string.IsNullOrWhiteSpace(method))
        {
            return null;
        }

        var steps = method.Split('(')[0].Split('.');

        return steps.Length > 2 ? string.Join('/', steps[..^2]) : null;
    }

    private static bool IsRooted(string path) =>
        path.StartsWith('/') || path.StartsWith('~') || (path.Length >= 2 && path[1] == ':');

    private static string Slashes(string path) => path.Replace('\\', '/');
}
