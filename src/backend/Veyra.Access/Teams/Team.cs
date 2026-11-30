using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>A team: what its members see and may open (ADR 0047).</summary>
/// <param name="Id">The team's ID.</param>
/// <param name="Name">Its name, unique.</param>
/// <param name="Description">What it is for, or null.</param>
/// <param name="BuiltIn">Whether it is <c>Everyone (today's access)</c>, which can be changed but not deleted.</param>
/// <param name="Areas">Its level in each area; an area left out is None.</param>
/// <param name="SimpleOnly">Whether it keeps its members to the Simple view.</param>
/// <param name="ShowSqlText">Whether its members see SQL statement text.</param>
/// <param name="ShowLogBodies">Whether its members see log message bodies.</param>
/// <param name="ShowRequestDetails">Whether its members see the attributes of logs and spans.</param>
/// <param name="Environments">The environments it sees, or <see langword="null"/> for every one.</param>
/// <param name="Blocks">
/// The blocks it sees, by topology ID or <c>system:</c> and a system's ID, or <see langword="null"/> for every one.
/// </param>
/// <param name="SingleSignOnGroup">The single sign-on group its members follow, or null.</param>
internal sealed record Team(
    Guid Id,
    string Name,
    string? Description,
    bool BuiltIn,
    IReadOnlyDictionary<AccessArea, AreaLevel> Areas,
    bool SimpleOnly,
    bool ShowSqlText,
    bool ShowLogBodies,
    bool ShowRequestDetails,
    IReadOnlyList<string>? Environments,
    IReadOnlyList<string>? Blocks,
    string? SingleSignOnGroup)
{
    /// <summary>The ID of <c>Everyone (today's access)</c>, which the migration creates.</summary>
    public static readonly Guid EveryoneId = new("00000000-0000-0000-0000-000000000001");
}
