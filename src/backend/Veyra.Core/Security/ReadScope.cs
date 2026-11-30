using Veyra.Core.Alerts;

namespace Veyra.Core.Security;

/// <summary>
/// What one person's reads may cover (ADR 0047): the environments their teams see, and within them the blocks.
/// Controllers take it from <see cref="CallerAccess.Scope"/> and hand it to the reads, which filter on the server, so
/// nothing outside it leaves Veyra. Background work, such as notifications and digests, reads with
/// <see cref="Everything"/>.
/// </summary>
/// <param name="Environments">The environments seen, or <see langword="null"/> for every one.</param>
/// <param name="Blocks">
/// The blocks seen within them, with systems resolved, or <see langword="null"/> for every one.
/// </param>
public sealed record ReadScope(IReadOnlySet<string>? Environments, VisibleBlocks? Blocks = null)
{
    /// <summary>What a team's block names a system with, before the system's ID.</summary>
    public const string SystemPrefix = "system:";

    /// <summary>Every environment, and records without one: an Admin's reads and Veyra's own.</summary>
    public static ReadScope Everything { get; } = new((IReadOnlySet<string>?)null);

    /// <summary>Whether the scope leaves anything out: some environments, or some blocks.</summary>
    public bool IsLimited => Environments is not null || Blocks is not null;

    /// <summary>
    /// The environments seen, in order, for a read that filters on them beside its own environment filter;
    /// <see langword="null"/> for every one. Empty for a person who sees none, which reads nothing.
    /// </summary>
    public IReadOnlyList<string>? Visible => Environments?.Order(StringComparer.Ordinal).ToList();

    /// <summary>
    /// A text that is the same for two scopes exactly when they see the same, for caches shared between people.
    /// </summary>
    public string Key =>
        (Environments is null ? "*" : string.Join('\n', Environments.Order(StringComparer.Ordinal)))
        + (Blocks is null ? "" : "\u001f" + Blocks.Key);

    /// <summary>
    /// The scope of a person's teams: their environments, and their blocks with each system resolved to the blocks
    /// the topology catalog puts in it now (ADR 0047).
    /// </summary>
    /// <param name="environments">The environments seen, or <see langword="null"/> for every one.</param>
    /// <param name="blocks">
    /// The blocks and systems (<c>system:</c> and its ID) seen, or <see langword="null"/> for every one.
    /// </param>
    /// <param name="systems">
    /// The blocks of each system by its ID; <see langword="null"/> when they are not known, so systems resolve to
    /// nothing. A system that is not in it, such as one deleted, resolves to nothing too.
    /// </param>
    /// <returns>The scope.</returns>
    public static ReadScope Of(
        IReadOnlySet<string>? environments,
        IReadOnlySet<string>? blocks,
        IReadOnlyDictionary<string, IReadOnlySet<string>>? systems) =>
        OfGrants(environments, [new ScopeGrant(environments, blocks)], systems);

    /// <summary>
    /// The scope of a person's teams, each team's grant on its own (ADR 0047): every block of the environments a team
    /// sees whole, and the blocks a team lists within its own environments, with each system resolved to the blocks
    /// the topology catalog puts in it now. One team's blocks never widen another team's environments.
    /// </summary>
    /// <param name="environments">
    /// The environments of all the grants together, or <see langword="null"/> when one sees every environment.
    /// </param>
    /// <param name="grants">Each team's grant.</param>
    /// <param name="systems">
    /// The blocks of each system by its ID; <see langword="null"/> when they are not known, so systems resolve to
    /// nothing. A system that is not in it, such as one deleted, resolves to nothing too.
    /// </param>
    /// <returns>The scope.</returns>
    public static ReadScope OfGrants(
        IReadOnlySet<string>? environments,
        IReadOnlyList<ScopeGrant> grants,
        IReadOnlyDictionary<string, IReadOnlySet<string>>? systems)
    {
        ArgumentNullException.ThrowIfNull(grants);

        // A grant of everything is everything; grants of whole environments only limit the environments.
        if (grants.Any(grant => grant.Environments is null && grant.Blocks is null))
        {
            return Everything;
        }

        if (grants.All(grant => grant.Blocks is null))
        {
            return environments is null ? Everything : new ReadScope(environments);
        }

        var resolved = new List<string>();
        var whole = new List<string>();

        foreach (var grant in grants)
        {
            if (grant.Blocks is null)
            {
                whole.AddRange(grant.Environments!);

                continue;
            }

            resolved.AddRange(Resolve(grant.Blocks, systems).Where(id => Within(id, grant.Environments)));
        }

        return new ReadScope(environments, new VisibleBlocks(resolved, whole));
    }

    /// <summary>Whether a block is seen: its environment, and the block within it.</summary>
    /// <param name="kind">Its kind.</param>
    /// <param name="environment">Its environment, or <see langword="null"/> for none.</param>
    /// <param name="name">Its name; for a database server, its engine and server.</param>
    /// <returns>Whether it is.</returns>
    public bool SeesBlock(AlertBlockKind kind, string? environment, string name) =>
        Sees(environment) && (Blocks is null || Blocks.Sees(kind, environment, name));

    /// <summary>
    /// Whether a block is seen in any environment the person sees, for a request that names no environment, such as
    /// a stack frame's code or an ignore. Always when every block is seen.
    /// </summary>
    /// <param name="kind">Its kind.</param>
    /// <param name="name">Its name.</param>
    /// <returns>Whether it is.</returns>
    public bool SeesBlockAnywhere(AlertBlockKind kind, string name)
    {
        ArgumentNullException.ThrowIfNull(name);

        // A team that sees an environment whole sees any block there.
        if (Blocks is null || Blocks.EveryBlockOf.Count > 0)
        {
            return true;
        }

        foreach (var id in Blocks.Ids)
        {
            if (VisibleBlocks.TryParse(id, out var listed, out var environment, out var named)
                && listed == kind
                && named == name
                && Sees(environment.Length == 0 ? null : environment))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// Whether a block of the map is seen, by its topology ID, <c>kind:environment:name</c>. An outside block or an
    /// agent belongs to no environment: it is seen when every block is, or when it is listed.
    /// </summary>
    /// <param name="id">The ID.</param>
    /// <returns>Whether it is.</returns>
    public bool SeesBlock(string id)
    {
        ArgumentNullException.ThrowIfNull(id);

        if (!VisibleBlocks.TryParse(id, out var kind, out var environment, out var name))
        {
            return Blocks is null || Blocks.Ids.Contains(id);
        }

        return SeesBlock(kind, environment.Length == 0 ? null : environment, name);
    }

    /// <summary>Whether an environment is seen; a record without one only when every environment is.</summary>
    /// <param name="environment">The environment, or <see langword="null"/> for none.</param>
    /// <returns>Whether it is.</returns>
    public bool Sees(string? environment) =>
        Environments is null || (environment is not null && Environments.Contains(environment));

    /// <summary>
    /// Whether a request for these environments may be answered: each must be seen. Nothing requested asks for every
    /// environment seen, which is always allowed.
    /// </summary>
    /// <param name="requested">The environments requested; <see langword="null"/> or empty for none named.</param>
    /// <returns>Whether it may; otherwise the request answers <c>404</c>, so nobody learns what exists.</returns>
    public bool Allows(IEnumerable<string>? requested) =>
        Environments is null || Named(requested).All(Environments.Contains);

    /// <summary>
    /// The environments a read covers: those requested, or every one the scope sees when none is named.
    /// </summary>
    /// <param name="requested">The environments requested; <see langword="null"/> or empty for none named.</param>
    /// <returns>
    /// The environments to read; <see langword="null"/> when nothing is named and every environment is seen. An empty
    /// list, for a person whose teams see no environment, reads nothing: every read that takes it matches no record.
    /// </returns>
    /// <exception cref="InvalidOperationException">
    /// The request is not one <see cref="Allows"/> lets through: a guard, so a read that skipped the check fails
    /// instead of answering more than the person sees.
    /// </exception>
    public IReadOnlyList<string>? Narrow(IEnumerable<string>? requested)
    {
        if (!Allows(requested))
        {
            throw new InvalidOperationException("The request names an environment outside the caller's scope.");
        }

        var named = Named(requested);

        if (named.Count > 0)
        {
            return named;
        }

        return Visible;
    }

    /// <summary>The one environment requested, as <see cref="Narrow(IEnumerable{string})"/> reads it.</summary>
    /// <param name="requested">The environment, or <see langword="null"/> or blank for none.</param>
    /// <returns>The environments to read; <see langword="null"/> for every one.</returns>
    public IReadOnlyList<string>? Narrow(string? requested) =>
        Narrow(string.IsNullOrWhiteSpace(requested) ? null : [requested.Trim()]);

    // A team's blocks with each system it lists resolved to the system's blocks.
    private static IEnumerable<string> Resolve(
        IEnumerable<string> blocks,
        IReadOnlyDictionary<string, IReadOnlySet<string>>? systems)
    {
        foreach (var block in blocks)
        {
            if (!block.StartsWith(SystemPrefix, StringComparison.Ordinal))
            {
                yield return block;
            }
            else if (systems is not null && systems.TryGetValue(block[SystemPrefix.Length..], out var members))
            {
                foreach (var member in members)
                {
                    yield return member;
                }
            }
        }
    }

    // Whether a block a team lists lies within the team's own environments. An outside block or an agent belongs to
    // none, so it stays; a block that names no environment stays only for a team that sees every one.
    private static bool Within(string id, IReadOnlyCollection<string>? environments) =>
        environments is null
        || !VisibleBlocks.TryParse(id, out _, out var environment, out _)
        || environments.Contains(environment);

    private static List<string> Named(IEnumerable<string>? requested) =>
        requested is null
            ? []
            : [.. requested.Where(one => !string.IsNullOrWhiteSpace(one)).Select(one => one.Trim()).Distinct()];
}
