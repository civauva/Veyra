using System.Security.Claims;
using Veyra.Access.Sessions;
using Veyra.Access.Settings;
using Veyra.Access.Users;
using Veyra.Core.Overview;
using Veyra.Core.Security;
using Veyra.Core.Settings;

namespace Veyra.Access.Overview;

/// <summary>
/// The Overview layouts of ADR 0046: a person's own board, else the default an Admin set, else Veyra's. Every saved
/// layout is checked against the tile catalogue; a stored one shows only the tiles Veyra still knows. A tile whose area
/// the person's teams do not open is left out of what they see and refused in what they save (ADR 0047). Changes to
/// the default join the settings history.
/// </summary>
/// <param name="store">Where layouts are kept.</param>
/// <param name="history">Where the default's changes are kept.</param>
/// <param name="users">Finds the Admin's name for the history.</param>
/// <param name="access">The access of the person asking, which decides the tiles open to them.</param>
internal sealed class OverviewLayoutService(
    OverviewLayoutStore store,
    SettingStore history,
    UserStore users,
    ICallerAccess access)
{
    /// <summary>The name the settings history shows for the default board.</summary>
    public const string DefaultName = "Default Overview board";

    /// <summary>The board a person's Advanced Overview shows.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The tiles open to them and whose board it is.</returns>
    public async Task<OverviewLayout> GetAsync(Guid userId, CancellationToken cancellationToken)
    {
        var (own, fallback) = await store.ReadAsync(userId, cancellationToken);
        var (tiles, source) = own is not null
            ? (OverviewTileCatalog.KeepKnown(own), OverviewLayoutSource.Own)
            : fallback is not null
                ? (OverviewTileCatalog.KeepKnown(fallback), OverviewLayoutSource.Default)
                : (OverviewTileCatalog.VeyraBoard, OverviewLayoutSource.Veyra);

        return new OverviewLayout([.. tiles.Where(tile => Opens(tile.Tile))], source);
    }

    /// <summary>The tiles that may be on the asking person's board, for Customize's Add a tile.</summary>
    /// <returns>The catalogue's tiles open to them, in its order.</returns>
    public IReadOnlyList<OverviewTileKind> Catalog() => [.. OverviewTileCatalog.Tiles.Where(kind => Opens(kind.Id))];

    /// <summary>Saves a person's own board.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="tiles">The tiles in board order.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes once the board is saved.</returns>
    /// <exception cref="AccessValidationException">
    /// The board is empty, breaks the catalogue's rules, or holds a tile not open to the person.
    /// </exception>
    public async Task SaveAsync(Guid userId, IReadOnlyList<OverviewTile>? tiles, CancellationToken cancellationToken)
    {
        var board = Checked(tiles);

        if (board.FirstOrDefault(tile => !Opens(tile.Tile)) is { } closed)
        {
            throw new AccessValidationException($"The tile '{closed.Tile}' is not open to you.");
        }

        await store.SaveAsync(userId, board, cancellationToken);
    }

    /// <summary>Drops a person's own board, so they see the default again.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>A task that completes once the board is gone.</returns>
    public async Task ResetAsync(Guid userId, CancellationToken cancellationToken)
    {
        await store.DeleteAsync(userId, cancellationToken);
    }

    /// <summary>Saves the default board, for everyone without their own, and records it in the settings history.</summary>
    /// <param name="by">The Admin.</param>
    /// <param name="tiles">The tiles in board order.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes once the board is saved and recorded.</returns>
    /// <exception cref="AccessValidationException">The board is empty or breaks the catalogue's rules.</exception>
    public async Task SaveDefaultAsync(
        ClaimsPrincipal by,
        IReadOnlyList<OverviewTile>? tiles,
        CancellationToken cancellationToken)
    {
        var board = Checked(tiles);

        await store.SaveAsync(null, board, cancellationToken);
        await RecordAsync(by, SettingChangeKind.Changed, [.. board.Select(tile => tile.Tile)], cancellationToken);
    }

    /// <summary>Drops the default board, so everyone without their own sees Veyra's again.</summary>
    /// <param name="by">The Admin.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>A task that completes once the default is gone.</returns>
    public async Task ResetDefaultAsync(ClaimsPrincipal by, CancellationToken cancellationToken)
    {
        if (await store.DeleteAsync(null, cancellationToken))
        {
            await RecordAsync(by, SettingChangeKind.Reset, [], cancellationToken);
        }
    }

    private bool Opens(string tile) => OverviewTileCatalog.Opens(access.Current, tile);

    private static IReadOnlyList<OverviewTile> Checked(IReadOnlyList<OverviewTile>? tiles)
    {
        if (tiles is null || tiles.Count == 0)
        {
            throw new AccessValidationException("A board needs at least one tile.");
        }

        if (tiles.Any(tile => tile is null || tile.Tile is null || tile.Size is null))
        {
            throw new AccessValidationException("Every tile needs a tile and a size.");
        }

        if (OverviewTileCatalog.Check(tiles) is { } problem)
        {
            throw new AccessValidationException(problem);
        }

        return tiles;
    }

    // The default's change names the tiles it holds, in board order, so the history says what everyone now sees.
    private async Task RecordAsync(
        ClaimsPrincipal by,
        SettingChangeKind kind,
        IReadOnlyList<string> fields,
        CancellationToken cancellationToken)
    {
        var userId = by.UserId();
        var user = await users.FindByIdAsync(userId, cancellationToken);

        await history.RecordSubjectAsync(
            new MonitoringChange(MonitoringSubject.Overview, DefaultName, MonitoringChangeKind.Changed, fields),
            kind,
            new SettingAuthor(userId, user?.DisplayName ?? "Unknown"),
            cancellationToken);
    }
}
