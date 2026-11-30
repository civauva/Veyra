namespace Veyra.Core.Security;

/// <summary>
/// What the person making a request may see and do (ADR 0047): computed from their role and teams on each request
/// and read by every module through <see cref="ICallerAccess"/>.
/// </summary>
/// <param name="IsAdmin">Whether they are an Admin, who has every area and every block.</param>
/// <param name="Levels">Their level in each area; an area left out is None.</param>
/// <param name="SimpleOnly">Whether every one of their teams keeps them to the Simple view.</param>
/// <param name="ShowSqlText">Whether SQL statement text is shown to them.</param>
/// <param name="ShowLogBodies">Whether log message bodies are shown to them.</param>
/// <param name="ShowRequestDetails">Whether the attributes of logs and spans are shown to them.</param>
/// <param name="Environments">The environments they see, or <see langword="null"/> for every one.</param>
/// <param name="Blocks">
/// The blocks they see, by topology ID or <c>system:</c> and a system's ID, or <see langword="null"/> for every one.
/// </param>
/// <param name="Teams">The names of their teams, for the app.</param>
public sealed record CallerAccess(
    bool IsAdmin,
    IReadOnlyDictionary<AccessArea, AreaLevel> Levels,
    bool SimpleOnly,
    bool ShowSqlText,
    bool ShowLogBodies,
    bool ShowRequestDetails,
    IReadOnlySet<string>? Environments,
    IReadOnlySet<string>? Blocks,
    IReadOnlyList<string> Teams)
{
    /// <summary>Access for someone not signed in, or in no team: nothing at all.</summary>
    public static CallerAccess Nobody { get; } = new(
        false,
        new Dictionary<AccessArea, AreaLevel>(),
        true,
        false,
        false,
        false,
        new HashSet<string>(),
        new HashSet<string>(),
        []);

    /// <summary>An Admin's access: everything.</summary>
    public static CallerAccess Everything { get; } = new(
        true,
        AccessAreas.All.ToDictionary(area => area, _ => AreaLevel.Edit),
        false,
        true,
        true,
        true,
        null,
        null,
        []);

    /// <summary>
    /// The blocks of each system of the topology catalog by its ID, as they are for this request;
    /// <see langword="null"/> until the request's check resolved them, so a team's systems see nothing then.
    /// </summary>
    public IReadOnlyDictionary<string, IReadOnlySet<string>>? Systems { get; init; }

    /// <summary>
    /// Each of their teams' grants, which their scope combines one by one so that no team's blocks widen another's
    /// environments (ADR 0047); <see langword="null"/> to read <see cref="Environments"/> and <see cref="Blocks"/> as
    /// one grant.
    /// </summary>
    public IReadOnlyList<ScopeGrant>? Grants { get; init; }

    /// <summary>What their reads may cover: the environments they see, and the blocks within them.</summary>
    public ReadScope Scope => Grants is null
        ? ReadScope.Of(Environments, Blocks, Systems)
        : ReadScope.OfGrants(Environments, Grants, Systems);

    /// <summary>Whether any of their blocks is a system, whose blocks are read from the topology catalog.</summary>
    public bool NamesSystems =>
        (Grants?.SelectMany(grant => grant.Blocks ?? []) ?? Blocks ?? Enumerable.Empty<string>())
            .Any(block => block.StartsWith(ReadScope.SystemPrefix, StringComparison.Ordinal));

    /// <summary>The same access with the systems' blocks as they are now, for one request (ADR 0047).</summary>
    /// <param name="systems">The blocks of each system by its ID.</param>
    /// <returns>The access.</returns>
    public CallerAccess WithSystems(IReadOnlyDictionary<string, IReadOnlySet<string>> systems) =>
        this with { Systems = systems };

    /// <summary>Their level in an area.</summary>
    /// <param name="area">The area.</param>
    /// <returns>The level; None when they have none.</returns>
    public AreaLevel Level(AccessArea area) => IsAdmin ? AreaLevel.Edit : Levels.GetValueOrDefault(area);

    /// <summary>Whether they reach a level in an area.</summary>
    /// <param name="area">The area.</param>
    /// <param name="level">The level needed.</param>
    /// <returns>Whether they do.</returns>
    public bool May(AccessArea area, AreaLevel level) => Level(area) >= level;

    /// <summary>Whether they see an environment; records without one only when they see every environment.</summary>
    /// <param name="environment">The environment, or <see langword="null"/> for none.</param>
    /// <returns>Whether they do.</returns>
    public bool Sees(string? environment) =>
        Environments is null || (environment is not null && Environments.Contains(environment));
}
