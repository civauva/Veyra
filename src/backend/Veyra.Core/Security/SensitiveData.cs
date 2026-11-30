using System.Diagnostics.CodeAnalysis;

namespace Veyra.Core.Security;

/// <summary>
/// What a person whose teams hide a kind of sensitive data gets instead of it (ADR 0047): SQL statement text, log
/// message bodies, and request details. Every module masks with these, so the marker and the keys that stay are the
/// same everywhere.
/// </summary>
public static class SensitiveData
{
    /// <summary>The text that stands in for a hidden value. The app shows it muted, with a lock.</summary>
    public const string Hidden = "hidden for your teams";

    /// <summary>Why a search for words of log messages is refused to someone who may not see them.</summary>
    public const string BodiesProblem = "Your teams hide log message bodies, so searching their text is off.";

    /// <summary>Why a filter on request details is refused to someone who may not see them.</summary>
    public const string DetailsProblem = "Your teams hide request details, so filtering by them is off.";

    /// <summary>Why a filter or split on a statement's text is refused to someone who may not see it.</summary>
    public const string SqlProblem = "Your teams hide SQL statement text, so filtering by it is off.";

    // Keys that name what sent a record and how it is built, not what it carried. They stay when request details are
    // hidden, because every screen shows them elsewhere anyway (the service, host, environment, route, and status) and
    // without them a record cannot be placed. Each entry matches the key itself and every key below it after a dot.
    private static readonly string[] _identityPrefixes =
    [
        "service",
        "deployment.environment",
        "container",
        "telemetry.sdk",
        "db.system",
        "db.operation",
    ];

    // Single keys that stay, for the same reason. Nothing that holds a value a person typed or a statement ran with:
    // url.full, db.query.text, exception.message, user and header attributes are all hidden.
    private static readonly HashSet<string> _identityKeys = new(StringComparer.Ordinal)
    {
        "host.name",
        "host.id",
        "otel.scope.name",
        "http.request.method",
        "http.response.status_code",
        "http.route",
        "url.scheme",
        "server.address",
        "server.port",
        "db.query.summary",
        "error.type",
        "exception.type",
        "code.function.name",
        "code.namespace",
    };

    // The attributes a database span keeps its statement in, in the new and the old conventions.
    private static readonly string[] _statementKeys = ["db.query.text", "db.statement"];

    // Every key that holds a statement's text: the spans' and the SQL Server statement series' (ADR 0020).
    private static readonly HashSet<string> _statementTextKeys =
        new(StringComparer.Ordinal) { "db.query.text", "db.statement", "query_text" };

    /// <summary>A text as the person may see it: itself, or the marker when their teams hide its kind.</summary>
    /// <param name="value">The text; nothing stays nothing, since there is nothing to hide.</param>
    /// <param name="shown">Whether their teams show its kind.</param>
    /// <returns>The text or the marker.</returns>
    [return: NotNullIfNotNull(nameof(value))]
    public static string? Text(string? value, bool shown) =>
        shown || string.IsNullOrEmpty(value) ? value : Hidden;

    /// <summary>
    /// Whether an attribute names what sent a record rather than what it carried, so it stays visible.
    /// </summary>
    /// <param name="key">The attribute's key.</param>
    /// <returns>Whether it stays.</returns>
    public static bool IsIdentity(string key)
    {
        ArgumentNullException.ThrowIfNull(key);

        if (_identityKeys.Contains(key))
        {
            return true;
        }

        // A Kubernetes object's name, such as k8s.pod.name; its UID and labels are hidden.
        if (key.StartsWith("k8s.", StringComparison.Ordinal) && key.EndsWith(".name", StringComparison.Ordinal))
        {
            return true;
        }

        return _identityPrefixes.Any(prefix =>
            key.Length == prefix.Length
                ? key.Equals(prefix, StringComparison.Ordinal)
                : key.StartsWith(prefix, StringComparison.Ordinal) && key[prefix.Length] == '.');
    }

    /// <summary>Attributes as the person may see them: all of them, or only the identity keys.</summary>
    /// <param name="attributes">The attributes.</param>
    /// <param name="shown">Whether their teams show request details.</param>
    /// <returns>The same attributes when shown; otherwise a copy with only the keys that stay.</returns>
    public static IReadOnlyDictionary<string, string> Details(
        IReadOnlyDictionary<string, string> attributes,
        bool shown)
    {
        ArgumentNullException.ThrowIfNull(attributes);

        if (shown)
        {
            return attributes;
        }

        return attributes
            .Where(attribute => IsIdentity(attribute.Key))
            .ToDictionary(attribute => attribute.Key, attribute => attribute.Value, StringComparer.Ordinal);
    }

    /// <summary>
    /// Why filtering or splitting by these keys is refused to the person, or nothing when it may run. The records a
    /// filter finds, and the lines a split draws, would tell what the hidden values hold.
    /// </summary>
    /// <param name="keys">The attribute keys the filter or split names.</param>
    /// <param name="showSqlText">Whether the person's teams show SQL text.</param>
    /// <param name="showRequestDetails">Whether the person's teams show request details.</param>
    /// <returns>The problem's title, or <see langword="null"/>.</returns>
    public static string? FilterProblem(IEnumerable<string> keys, bool showSqlText, bool showRequestDetails)
    {
        ArgumentNullException.ThrowIfNull(keys);

        var named = keys.ToList();

        if (!showSqlText && named.Any(_statementTextKeys.Contains))
        {
            return SqlProblem;
        }

        return !showRequestDetails && named.Any(key => !IsIdentity(key))
            ? DetailsProblem
            : null;
    }

    /// <summary>
    /// A span's name as the person may see it. Database instrumentations often name a span after its statement; when
    /// SQL text is hidden, such a name becomes the statement's summary, or the database system's query.
    /// </summary>
    /// <param name="name">The span's name.</param>
    /// <param name="attributes">The span's attributes, where its statement and summary are.</param>
    /// <param name="showSqlText">Whether the person's teams show SQL text.</param>
    /// <returns>The name, or what stands in for the statement.</returns>
    public static string SpanName(string name, IReadOnlyDictionary<string, string> attributes, bool showSqlText)
    {
        ArgumentNullException.ThrowIfNull(name);
        ArgumentNullException.ThrowIfNull(attributes);

        if (showSqlText)
        {
            return name;
        }

        // Instrumentations name a span after the whole statement or after its first words.
        var trimmed = name.Trim();
        var named = trimmed.Length > 0 && _statementKeys
            .Select(key => attributes.GetValueOrDefault(key)?.Trim())
            .Any(statement => !string.IsNullOrEmpty(statement)
                && (trimmed.StartsWith(statement, StringComparison.Ordinal)
                    || statement.StartsWith(trimmed, StringComparison.Ordinal)));

        if (!named)
        {
            return name;
        }

        var system = attributes.GetValueOrDefault("db.system.name")
            ?? attributes.GetValueOrDefault("db.system")
            ?? "database";

        return attributes.GetValueOrDefault("db.query.summary") is { Length: > 0 } summary
            ? summary
            : $"{system} query";
    }
}
