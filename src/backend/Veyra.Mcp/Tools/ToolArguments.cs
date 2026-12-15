using System.Globalization;

namespace Veyra.Mcp.Tools;

/// <summary>Checks and shapes what an agent passes to a tool before it becomes part of a route (ADR 0084).</summary>
internal static class ToolArguments
{
    /// <summary>The windows a tool reads, as Veyra's screens offer them.</summary>
    public static readonly IReadOnlyDictionary<string, TimeSpan> Ranges = new Dictionary<string, TimeSpan>
    {
        ["15m"] = TimeSpan.FromMinutes(15),
        ["1h"] = TimeSpan.FromHours(1),
        ["6h"] = TimeSpan.FromHours(6),
        ["24h"] = TimeSpan.FromHours(24),
        ["7d"] = TimeSpan.FromDays(7),
    };

    /// <summary>The database engines Veyra reads.</summary>
    public static readonly IReadOnlySet<string> Engines = new HashSet<string>(StringComparer.Ordinal)
    {
        "microsoft.sql_server",
        "postgresql",
    };

    /// <summary>The areas of a database server a tool reads.</summary>
    public static readonly IReadOnlySet<string> DatabaseAreas = new HashSet<string>(StringComparer.Ordinal)
    {
        "queries", "tuning", "waits", "blocking", "backups", "storage", "jobs", "events", "server", "availability",
        "configuration", "live",
    };

    /// <summary>A window's query parameters: <c>range</c>, and <c>from</c> and <c>to</c> for reads that take those.</summary>
    /// <param name="range">The window asked for; one hour when left out.</param>
    /// <param name="now">The time.</param>
    /// <returns>The parameters.</returns>
    /// <exception cref="ToolArgumentException">When the window is not one of <see cref="Ranges"/>.</exception>
    public static (string Name, string? Value)[] Window(string? range, DateTimeOffset now)
    {
        var name = string.IsNullOrWhiteSpace(range) ? "1h" : range.Trim();

        if (!Ranges.TryGetValue(name, out var length))
        {
            throw new ToolArgumentException($"range is one of {string.Join(", ", Ranges.Keys)}.");
        }

        return
        [
            ("range", name),
            ("from", (now - length).ToString("O", CultureInfo.InvariantCulture)),
            ("to", now.ToString("O", CultureInfo.InvariantCulture)),
        ];
    }

    /// <summary>A required text, trimmed.</summary>
    /// <param name="name">The argument's name.</param>
    /// <param name="value">What the agent passed.</param>
    /// <param name="longest">The longest it may be.</param>
    /// <returns>The text.</returns>
    /// <exception cref="ToolArgumentException">When it is empty or too long.</exception>
    public static string Text(string name, string? value, int longest = 500)
    {
        var text = value?.Trim();

        if (string.IsNullOrEmpty(text) || text.Length > longest)
        {
            throw new ToolArgumentException($"{name} is needed, at most {longest} characters.");
        }

        return text;
    }

    /// <summary>One of a set of values.</summary>
    /// <param name="name">The argument's name.</param>
    /// <param name="value">What the agent passed.</param>
    /// <param name="allowed">The values allowed.</param>
    /// <returns>The value.</returns>
    /// <exception cref="ToolArgumentException">When it is not one of them.</exception>
    public static string OneOf(string name, string? value, IReadOnlySet<string> allowed)
    {
        var text = value?.Trim() ?? string.Empty;

        return allowed.Contains(text)
            ? text
            : throw new ToolArgumentException($"{name} is one of {string.Join(", ", allowed.Order())}.");
    }

    /// <summary>A limit between 1 and a tool's most.</summary>
    /// <param name="value">What the agent passed.</param>
    /// <param name="most">The tool's most, also its default.</param>
    /// <returns>The limit.</returns>
    public static int Limit(int? value, int most) => Math.Clamp(value ?? most, 1, most);

    /// <summary>A route: a path whose segments are escaped, and the query parameters that have a value.</summary>
    /// <param name="path">The path, with <c>{0}</c>, <c>{1}</c> for its segments.</param>
    /// <param name="segments">The segments.</param>
    /// <param name="query">The query parameters.</param>
    /// <returns>The route.</returns>
    public static string Route(string path, string[] segments, params (string Name, string? Value)[] query)
    {
        var filled = string.Format(
            CultureInfo.InvariantCulture,
            path,
            segments.Select(segment => (object)Uri.EscapeDataString(segment)).ToArray());
        var pairs = query
            .Where(pair => !string.IsNullOrEmpty(pair.Value))
            .Select(pair => $"{Uri.EscapeDataString(pair.Name)}={Uri.EscapeDataString(pair.Value!)}")
            .ToList();

        return pairs.Count == 0 ? filled : $"{filled}?{string.Join('&', pairs)}";
    }
}
