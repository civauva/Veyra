using Veyra.Core.Alerts;
using Veyra.Core.Things;

namespace Veyra.Query.Things;

/// <summary>
/// A thing resolved to the block its alerts name (ADR 0058): a service, host, database server, or container is its own
/// block; a job is its service's or database server's, with the job's name in the part; a check is its block by name.
/// </summary>
/// <param name="Id">The thing as it was asked for, with a job's or check's environment filled in.</param>
/// <param name="Kind">The kind of the block its alerts name.</param>
/// <param name="Name">The block's name as alerts name it.</param>
/// <param name="Environment">The thing's environment, or null for none.</param>
/// <param name="Part">The part its alerts must name, such as a SQL Server Agent job's name; null for any part.</param>
/// <param name="ByEnvironment">
/// Whether its alerts must be of its environment, or name none: a service's, a job's, or a check's. A host's, database
/// server's, or container's alerts light it in any environment, as they light its row of the lists.
/// </param>
internal sealed record ThingTarget(
    ThingId Id,
    AlertBlockKind Kind,
    string Name,
    string? Environment,
    string? Part,
    bool ByEnvironment)
{
    /// <summary>For a database server, its engine, such as <c>microsoft.sql_server</c>; null for other things.</summary>
    public string? Engine => Id.Kind == ThingKinds.Database ? Name.Split(' ', 2)[0] : null;

    /// <summary>
    /// A service, host, database server, or container: its own block. A container is named `host/name` when its host
    /// is known, as its page's address names it, and its alerts carry the host in their part (ADR 0018); by its name
    /// alone it is every container of that name.
    /// </summary>
    /// <param name="id">The thing; its kind must be one of those four.</param>
    /// <returns>The target.</returns>
    /// <exception cref="ArgumentException">The thing is a job or a check, which name another block.</exception>
    public static ThingTarget Block(ThingId id)
    {
        ArgumentNullException.ThrowIfNull(id);

        var kind = id.Kind switch
        {
            ThingKinds.Service => AlertBlockKind.Service,
            ThingKinds.Host => AlertBlockKind.Host,
            ThingKinds.Database => AlertBlockKind.Database,
            ThingKinds.Container => AlertBlockKind.Container,
            _ => throw new ArgumentException($"A {id.Kind} is not a block of its own.", nameof(id)),
        };

        // Neither Docker's names nor host names hold a slash, so the first one parts the host from the name.
        if (kind == AlertBlockKind.Container && id.Name.IndexOf('/', StringComparison.Ordinal) is > 0 and var slash)
        {
            return new ThingTarget(id, kind, id.Name[(slash + 1)..], null, id.Name[..slash], ByEnvironment: false);
        }

        return new ThingTarget(
            id,
            kind,
            id.Name,
            id.EnvironmentOrNull,
            null,
            ByEnvironment: kind == AlertBlockKind.Service);
    }
}
