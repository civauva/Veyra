using Veyra.Core.Alerts;

namespace Veyra.Query.Things;

/// <summary>
/// The kinds of thing that take a display name (ADR 0072), and how they are written in the store and the API. An
/// uptime check has a name of its own, edited on its page, and takes none.
/// </summary>
internal static class DisplayNameKinds
{
    /// <summary>The kind as text: <c>service</c>, <c>host</c>, <c>database</c>, or <c>container</c>.</summary>
    /// <param name="kind">The kind.</param>
    /// <returns>Its text.</returns>
    public static string Text(AlertBlockKind kind) => kind switch
    {
        AlertBlockKind.Service => "service",
        AlertBlockKind.Host => "host",
        AlertBlockKind.Database => "database",
        AlertBlockKind.Container => "container",
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "This kind of thing takes no display name."),
    };

    /// <summary>Reads a kind that takes a display name.</summary>
    /// <param name="text">The kind as text.</param>
    /// <param name="kind">The kind, when it is one.</param>
    /// <returns>Whether it is.</returns>
    public static bool TryParse(string? text, out AlertBlockKind kind)
    {
        kind = text switch
        {
            "service" => AlertBlockKind.Service,
            "host" => AlertBlockKind.Host,
            "database" => AlertBlockKind.Database,
            "container" => AlertBlockKind.Container,
            _ => default,
        };

        return kind != default;
    }

    /// <summary>Whether a kind takes a display name.</summary>
    /// <param name="kind">The kind.</param>
    /// <returns>Whether it does.</returns>
    public static bool Takes(AlertBlockKind kind) =>
        kind is AlertBlockKind.Service or AlertBlockKind.Host or AlertBlockKind.Database or AlertBlockKind.Container;
}
