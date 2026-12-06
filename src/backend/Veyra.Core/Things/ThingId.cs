namespace Veyra.Core.Things;

/// <summary>
/// A thing as pins and the menu's states name it (ADR 0058): its kind, its environment, and its name.
/// </summary>
/// <param name="Kind">One of the <see cref="ThingKinds"/>.</param>
/// <param name="Environment">The environment; empty for a host, database server, or container that names none.</param>
/// <param name="Name">
/// The name its page addresses it by: a service, host, or container name; a database server's engine and server; a
/// job's ID from <c>GET /api/v1/jobs</c>; a check's ID.
/// </param>
public sealed record ThingId(string Kind, string Environment, string Name)
{
    /// <summary>The environment, or <see langword="null"/> when it is empty.</summary>
    public string? EnvironmentOrNull => Environment.Length == 0 ? null : Environment;

    /// <summary>The ID as the API writes it.</summary>
    /// <returns><c>kind:environment:name</c>.</returns>
    public override string ToString() => $"{Kind}:{Environment}:{Name}";
}
