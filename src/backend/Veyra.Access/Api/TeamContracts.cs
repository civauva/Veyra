using System.ComponentModel.DataAnnotations;

namespace Veyra.Access.Api;

/// <summary>A team as an Admin saves it (ADR 0047).</summary>
/// <param name="Name">Its name, unique.</param>
/// <param name="Description">What it is for, or null.</param>
/// <param name="Areas">Its level in each area by name, such as <c>{"logs": "view"}</c>; an area left out is none.</param>
/// <param name="SimpleOnly">Whether it keeps its members to the Simple view.</param>
/// <param name="ShowSqlText">Whether its members see SQL statement text.</param>
/// <param name="ShowLogBodies">Whether its members see log message bodies.</param>
/// <param name="ShowRequestDetails">Whether its members see the attributes of logs and spans.</param>
/// <param name="Environments">The environments it sees, or null for every one.</param>
/// <param name="Blocks">The systems and blocks it sees, or null for every one.</param>
/// <param name="SingleSignOnGroup">The single sign-on group its members follow, or null.</param>
public sealed record TeamRequest(
    [Required] string Name,
    string? Description,
    IReadOnlyDictionary<string, string>? Areas,
    bool SimpleOnly,
    bool ShowSqlText,
    bool ShowLogBodies,
    bool ShowRequestDetails,
    IReadOnlyList<string>? Environments,
    IReadOnlyList<string>? Blocks,
    string? SingleSignOnGroup);

/// <summary>A team with its members (ADR 0047).</summary>
/// <param name="Id">The team's ID.</param>
/// <param name="Name">Its name.</param>
/// <param name="Description">What it is for, or null.</param>
/// <param name="BuiltIn">Whether it is Everyone (today's access), which cannot be deleted.</param>
/// <param name="Areas">Its level in each area it opens, by name.</param>
/// <param name="SimpleOnly">Whether it keeps its members to the Simple view.</param>
/// <param name="ShowSqlText">Whether its members see SQL statement text.</param>
/// <param name="ShowLogBodies">Whether its members see log message bodies.</param>
/// <param name="ShowRequestDetails">Whether its members see the attributes of logs and spans.</param>
/// <param name="Environments">The environments it sees, or null for every one.</param>
/// <param name="Blocks">The systems and blocks it sees, or null for every one.</param>
/// <param name="SingleSignOnGroup">The single sign-on group its members follow, or null.</param>
/// <param name="Members">Its members.</param>
public sealed record TeamResponse(
    Guid Id,
    string Name,
    string? Description,
    bool BuiltIn,
    IReadOnlyDictionary<string, string> Areas,
    bool SimpleOnly,
    bool ShowSqlText,
    bool ShowLogBodies,
    bool ShowRequestDetails,
    IReadOnlyList<string>? Environments,
    IReadOnlyList<string>? Blocks,
    string? SingleSignOnGroup,
    IReadOnlyList<TeamMemberResponse> Members);

/// <summary>A person in a team.</summary>
/// <param name="UserId">The person's ID.</param>
/// <param name="FromGroup">Whether their single sign-on group put them there.</param>
public sealed record TeamMemberResponse(Guid UserId, bool FromGroup);

/// <summary>The teams a person should be in, replacing those an Admin chose before.</summary>
/// <param name="Teams">The teams' IDs.</param>
public sealed record UserTeamsRequest([Required] IReadOnlyList<Guid> Teams);

/// <summary>What a person may see and do (ADR 0047), as the app needs it for the menu and the screens.</summary>
/// <param name="IsAdmin">Whether they are an Admin, who has everything.</param>
/// <param name="Areas">Their level in each area they may open, by name.</param>
/// <param name="SimpleOnly">Whether their teams keep them to the Simple view.</param>
/// <param name="ShowSqlText">Whether they see SQL statement text.</param>
/// <param name="ShowLogBodies">Whether they see log message bodies.</param>
/// <param name="ShowRequestDetails">Whether they see the attributes of logs and spans.</param>
/// <param name="Environments">The environments they see, or null for every one.</param>
/// <param name="Blocks">The systems and blocks they see, or null for every one.</param>
/// <param name="Teams">Their teams' names.</param>
public sealed record AccessSummaryResponse(
    bool IsAdmin,
    IReadOnlyDictionary<string, string> Areas,
    bool SimpleOnly,
    bool ShowSqlText,
    bool ShowLogBodies,
    bool ShowRequestDetails,
    IReadOnlyList<string>? Environments,
    IReadOnlyList<string>? Blocks,
    IReadOnlyList<string> Teams);

/// <summary>A person's effective access and which team gives each part of it (ADR 0047).</summary>
/// <param name="Access">What they may see and do.</param>
/// <param name="Teams">Their teams.</param>
/// <param name="AreaFrom">Per area they may open, the teams that give their level.</param>
/// <param name="SensitiveFrom">Per kind of sensitive data shown (sql-text, log-bodies, request-details), the teams.</param>
/// <param name="ScopeFrom">Per environment and block they see, the teams; empty when they see everything.</param>
public sealed record UserAccessResponse(
    AccessSummaryResponse Access,
    IReadOnlyList<TeamReferenceResponse> Teams,
    IReadOnlyDictionary<string, IReadOnlyList<string>> AreaFrom,
    IReadOnlyDictionary<string, IReadOnlyList<string>> SensitiveFrom,
    IReadOnlyDictionary<string, IReadOnlyList<string>> ScopeFrom);

/// <summary>A team by its ID and name.</summary>
/// <param name="Id">The team's ID.</param>
/// <param name="Name">Its name.</param>
public sealed record TeamReferenceResponse(Guid Id, string Name);
