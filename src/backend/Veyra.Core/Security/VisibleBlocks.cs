using Veyra.Core.Alerts;

namespace Veyra.Core.Security;

/// <summary>
/// The blocks a person sees within their environments (ADR 0047), by topology ID, <c>kind:environment:name</c>, with
/// every system their teams list already resolved to its blocks. Reads filter on it on the server: in SQL by
/// <see cref="Names"/> and <see cref="Keys"/>, and in memory by <see cref="Sees(AlertBlockKind, string?, string)"/>.
/// </summary>
/// <remarks>
/// A host, database server, or container whose telemetry names no environment belongs to every environment (ADR 0018),
/// so it is seen when its block is listed in any environment. A service always names its own.
/// </remarks>
public sealed class VisibleBlocks
{
    private static readonly AlertBlockKind[] _kinds =
        [
            AlertBlockKind.Service,
            AlertBlockKind.Host,
            AlertBlockKind.Database,
            AlertBlockKind.Container,
            AlertBlockKind.Check,
        ];

    private readonly HashSet<(AlertBlockKind Kind, string Name)> _anyEnvironment = [];

    private readonly Dictionary<AlertBlockKind, List<string>> _names = [];

    private readonly HashSet<string> _everyBlockOf;

    /// <summary>Creates the set.</summary>
    /// <param name="ids">The blocks' topology IDs; anything else, such as an unresolved system, sees nothing.</param>
    /// <param name="everyBlockOf">
    /// Environments of which every block is seen, from a team that sees them whole beside one that sees only some
    /// blocks (ADR 0047); none when <see langword="null"/>.
    /// </param>
    public VisibleBlocks(IEnumerable<string> ids, IEnumerable<string>? everyBlockOf = null)
    {
        ArgumentNullException.ThrowIfNull(ids);

        Ids = new HashSet<string>(ids, StringComparer.Ordinal);
        EveryBlockOf = [.. (everyBlockOf ?? []).Where(one => one.Length > 0).Distinct().Order(StringComparer.Ordinal)];
        _everyBlockOf = [.. EveryBlockOf];
        var keys = new SortedSet<string>(StringComparer.Ordinal);
        var named = new SortedSet<string>(StringComparer.Ordinal);

        foreach (var id in Ids)
        {
            if (!TryParse(id, out var kind, out var environment, out var name))
            {
                continue;
            }

            if (!_names.TryGetValue(kind, out var names))
            {
                names = [];
                _names[kind] = names;
            }

            if (!names.Contains(name, StringComparer.Ordinal))
            {
                names.Add(name);
            }

            keys.Add($"{(int)kind}:{environment}:{name}");
            named.Add(id);

            if (kind != AlertBlockKind.Service)
            {
                _anyEnvironment.Add((kind, name));
                keys.Add($"{(int)kind}::{name}");
                named.Add($"{Word(kind)}::{name}");
            }
        }

        Keys = [.. keys];
        NamedKeys = [.. named];
        Key = string.Join('\n', Ids.Order(StringComparer.Ordinal))
            + (EveryBlockOf.Count == 0 ? "" : "\u001e" + string.Join('\n', EveryBlockOf));
    }

    /// <summary>The blocks' topology IDs.</summary>
    public IReadOnlySet<string> Ids { get; }

    /// <summary>
    /// The environments of which every block is seen, in order, for a read that compares
    /// <c>environment = ANY(...)</c> with them beside the blocks' keys. A host, database server, or container that
    /// names no environment is not seen through them: only through its own block.
    /// </summary>
    public IReadOnlyList<string> EveryBlockOf { get; }

    /// <summary>
    /// Each block as its kind's number, environment, and name, <c>1:production:checkout</c>, for a read that compares
    /// <c>block_kind || ':' || coalesce(environment, '') || ':' || name</c> with them. Hosts, database servers, and
    /// containers also come without an environment, for telemetry that names none.
    /// </summary>
    public IReadOnlyList<string> Keys { get; }

    /// <summary>
    /// Each block's topology ID, and for hosts, database servers, and containers also without an environment, for a
    /// read that keeps the kind by its name, as alerts do, and compares
    /// <c>kind || ':' || coalesce(environment, '') || ':' || name</c> with them.
    /// </summary>
    public IReadOnlyList<string> NamedKeys { get; }

    /// <summary>
    /// A text that is the same for two sets exactly when they hold the same blocks, for shared caches.
    /// </summary>
    public string Key { get; }

    /// <summary>The topology ID of a block.</summary>
    /// <param name="kind">Its kind.</param>
    /// <param name="environment">Its environment, or <see langword="null"/> for none.</param>
    /// <param name="name">Its name; for a database server its engine and server.</param>
    /// <returns>The ID, <c>kind:environment:name</c>.</returns>
    public static string Id(AlertBlockKind kind, string? environment, string name) =>
        $"{Word(kind)}:{environment}:{name}";

    /// <summary>Reads a topology ID of a service, host, database server, or container.</summary>
    /// <param name="id">The ID.</param>
    /// <param name="kind">Its kind.</param>
    /// <param name="environment">Its environment; empty for none.</param>
    /// <param name="name">Its name.</param>
    /// <returns>Whether it is one.</returns>
    public static bool TryParse(string id, out AlertBlockKind kind, out string environment, out string name)
    {
        ArgumentNullException.ThrowIfNull(id);

        var parts = id.Split(':', 3);
        kind = default;
        environment = "";
        name = "";

        if (parts.Length != 3 || parts[2].Length == 0)
        {
            return false;
        }

        var known = _kinds.Where(one => Word(one) == parts[0]).ToList();

        if (known.Count == 0)
        {
            return false;
        }

        kind = known[0];
        environment = parts[1];
        name = parts[2];

        return true;
    }

    /// <summary>The names of the blocks of one kind, for a read that narrows by name through its index first.</summary>
    /// <param name="kind">The kind.</param>
    /// <returns>The names; empty when none of the kind is seen.</returns>
    public IReadOnlyList<string> Names(AlertBlockKind kind) =>
        _names.TryGetValue(kind, out var names) ? names : [];

    /// <summary>Whether a block is seen.</summary>
    /// <param name="kind">Its kind.</param>
    /// <param name="environment">Its environment, or <see langword="null"/> for none.</param>
    /// <param name="name">Its name.</param>
    /// <returns>Whether it is.</returns>
    public bool Sees(AlertBlockKind kind, string? environment, string name) =>
        Ids.Contains(Id(kind, environment, name))
        || (!string.IsNullOrEmpty(environment) && _everyBlockOf.Contains(environment))
        || (string.IsNullOrEmpty(environment)
            && kind != AlertBlockKind.Service
            && _anyEnvironment.Contains((kind, name)));

    /// <summary>
    /// Whether a block of the map is seen, by its topology ID; an outside block or an agent only when listed.
    /// </summary>
    /// <param name="id">The ID.</param>
    /// <returns>Whether it is.</returns>
    public bool Sees(string id)
    {
        ArgumentNullException.ThrowIfNull(id);

        return TryParse(id, out var kind, out var environment, out var name)
            ? Sees(kind, environment.Length == 0 ? null : environment, name)
            : Ids.Contains(id);
    }

    private static string Word(AlertBlockKind kind) => kind switch
    {
        AlertBlockKind.Host => "host",
        AlertBlockKind.Database => "database",
        AlertBlockKind.Container => "container",
        AlertBlockKind.Check => "check",
        _ => "service",
    };
}
