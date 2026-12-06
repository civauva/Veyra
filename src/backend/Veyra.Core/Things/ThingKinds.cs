namespace Veyra.Core.Things;

/// <summary>
/// The kinds of thing the menu lists and a thing's page shows (ADR 0058), as the API, the pins, and the IDs spell
/// them.
/// </summary>
public static class ThingKinds
{
    /// <summary>A service, named by its <c>service.name</c>.</summary>
    public const string Service = "service";

    /// <summary>A database server, named by its engine and server, such as <c>microsoft.sql_server sql-01</c>.</summary>
    public const string Database = "database";

    /// <summary>A host, named by its <c>host.name</c>.</summary>
    public const string Host = "host";

    /// <summary>A container, named by its <c>container.name</c>.</summary>
    public const string Container = "container";

    /// <summary>A job, named by the ID its page has (ADR 0027).</summary>
    public const string Job = "job";

    /// <summary>An uptime check, named by the ID its page has (ADR 0049).</summary>
    public const string Check = "check";

    /// <summary>Every kind, in the order of the menu's Inventory.</summary>
    public static readonly IReadOnlyList<string> All = [Service, Database, Host, Container, Job, Check];

    /// <summary>Whether a word is one of the kinds, exactly as spelled here.</summary>
    /// <param name="kind">The word; may be null.</param>
    /// <returns><see langword="true"/> when it is a kind.</returns>
    public static bool IsKind(string? kind) => kind is not null && All.Contains(kind, StringComparer.Ordinal);
}
