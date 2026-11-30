namespace Veyra.Access.Teams;

/// <summary>A team and who is in it (ADR 0047).</summary>
/// <param name="Team">The team.</param>
/// <param name="Members">Its members, the earliest first.</param>
internal sealed record TeamWithMembers(Team Team, IReadOnlyList<TeamMember> Members);
